// Runs on the audio thread, together with tuner.js, which app.js joins in front of this file. The pitches you see are the pitches you hear.
//
// Each instrument is a wave read from tables. A table exists for every three semitones and several loudness levels, and holds
// only harmonics that fit below 16 kHz, so nothing aliases. What differs is where the harmonics come from:
//   strings   the bridge of a bowed string is pushed by a sawtooth. Three players a note. The bodies are filters (rooms.js).
//   brass     a loud wave steepens on its way down the tube, so a brass note gets brighter as it gets louder (Fubini's series).
//   woodwind  a clarinet: a tube closed at the reed favours odd harmonics, and open tone holes let the high ones escape.
//   sine      one harmonic.
const SIZE = 2048, LEVELS = 6, LOW = 24, STEP = 3, BANDS = 28, TAU = 2 * Math.PI;
const SINE = new Float32Array(SIZE); for (let i = 0; i < SIZE; i++) SINE[i] = Math.sin(TAU * i / SIZE);
const clamp = (x, lo, hi) => x < lo ? lo : x > hi ? hi : x;
const mix = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
const hzOf = key => 440 * 2 ** ((key - 69) / 12);

function bessel(n, x) { let s = 0; const m = 64 + 2 * n; for (let i = 0; i < m; i++) { const a = Math.PI * (i + .5) / m; s += Math.cos(n * a - x * Math.sin(a)); } return s / m; }

const SPECTRUM = {
  strings(n, hz, key, level) { const corner = 700 * 2 ** (level * 3.4), f = n * hz; return 1 / n / (1 + (f / corner) ** 2) ** .75; },
  brass(n, hz, key, level) {
    const steep = .25 + .72 * level, f = n * hz, bell = 560 * 2 ** ((key - 40) / 22); // tuba, trombone, trumpet: smaller bells radiate from higher up
    return 2 / (n * steep) * bessel(n, n * steep) * (f / bell) / Math.sqrt(1 + (f / bell) ** 2) / (1 + (f / 5200) ** 2);
  },
  woodwind(n, hz, key, level) {
    const f = n * hz, even = mix(.05, .32, (key - 60) / 18), cutoff = 1500;
    const holes = mix(even, .8, (f - 900) / 2200); // above the cutoff the tube no longer favours odd harmonics
    return n ** -mix(1.75, 1.05, level) * (n % 2 ? 1 : holes) / (1 + (f / cutoff) ** 2) ** mix(.9, .55, level);
  },
};

function makeTables(spectrum, rate) {
  const data = new Float32Array(BANDS * LEVELS * (SIZE + 1));
  for (let b = 0; b < BANDS; b++) {
    const key = LOW + b * STEP + 1, hz = hzOf(key), top = hzOf(key + 2.5), count = Math.min(110, Math.max(1, Math.floor(Math.min(16000, rate * .45) / top)));
    for (let l = 0; l < LEVELS; l++) {
      const at = (b * LEVELS + l) * (SIZE + 1), amps = []; let power = 0;
      for (let n = 1; n <= count; n++) { const a = spectrum(n, hz, key, l / (LEVELS - 1)); amps.push(a); power += a * a; }
      for (let n = 1; n <= count; n++) { const a = amps[n - 1] / Math.sqrt(power / 2); if (Math.abs(a) < 1e-5) continue; for (let i = 0; i < SIZE; i++) data[at + i] += a * SINE[n * i & SIZE - 1]; }
      data[at + SIZE] = data[at];
    }
  }
  return data;
}

// drift: how far, in cents, a player wanders; vibrato: cents, rate, seconds before it starts
const KINDS = {
  sine: { gain: .27, players: 1, drift: 0, vibrato: [0, 5, 0], out: 0 },
  strings: { gain: .25, players: 3, drift: 1.1, vibrato: [5.5, 5.5, .35], out: 1 },
  woodwind: { gain: .20, players: 1, drift: .5, vibrato: [.8, 4.6, .6], out: 0 },
  brass: { gain: .16, players: 1, drift: .5, vibrato: [2.2, 5.1, .7], out: 0 },
};

// Where a chord beats. Two notes beat where harmonic n of one nearly meets harmonic m of the other: they swell and cancel as they
// slide past each other. Pure sines have no harmonics to meet, but three of them swell when their difference tones nearly agree.
// Chosen by the keys alone, in equal temperament, so the same circles stay while the tuning changes.
const FASTEST = 16, beatName = v => v.map(v => v.id).join();
function findBeats(voices) {
  const u = [...new Map(voices.map(v => [v.key, v])).values()].sort((a, b) => a.key - b.key), hz = u.map(v => hzOf(v.key)), found = [];
  if (u.length && u[0].kind === 'sine') {
    for (let a = 0; a < u.length; a++) for (let b = a + 1; b < u.length; b++) for (let c = b + 1; c < u.length; c++) {
      const [i, j, rate] = [[1, 1], [2, 1], [1, 2]].map(([i, j]) => [i, j, Math.abs(i * (hz[b] - hz[a]) - j * (hz[c] - hz[b]))]).sort((x, y) => x[2] - y[2])[0];
      if (rate > .05 && rate < FASTEST) found.push({ voices: [u[a], u[b], u[c]], times: [-i, i + j, -j], strength: 1 / (i * j) / (1 + rate / 8) });
    }
  } else {
    const loud = u.map((v, i) => { const h = Array.from({ length: 8 }, (_, n) => SPECTRUM[v.kind](n + 1, hz[i], v.key, .5)), all = Math.hypot(...h); return h.map(x => x / all); });
    for (let a = 0; a < u.length; a++) for (let b = a + 1; b < u.length; b++) { let best = null; if ((u[b].key - u[a].key) % 12 === 0) continue;
      for (let n = 2; n <= 8; n++) for (let m = 1; m < n; m++) { const A = loud[a][n - 1], B = loud[b][m - 1], strength = Math.min(Math.abs(A), Math.abs(B)); if (Math.abs(1200 * Math.log2(n * hz[a] / m / hz[b])) < 45 && Math.abs(n * hz[a] - m * hz[b]) < FASTEST && strength > (best?.strength ?? .01)) best = { voices: [u[a], u[b]], times: [n, -m], level: [A, B], strength }; }
      if (best) found.push(best); }
  }
  return found.sort((a, b) => b.strength - a.strength).slice(0, 4);
}
// How far a beat is through its swell right now, 0 to 1, from the phases that are sounding
function swellOf({ voices, times, level }) {
  if (!level) return .5 + .5 * Math.cos(TAU / SIZE * voices.reduce((s, v, i) => s + times[i] * v.players[0].phase, 0));
  let re = 0, im = 0, sum = 0, gap = 0; voices.forEach((v, i) => { const n = Math.abs(times[i]), a = level[i] * v.last / v.players.length; for (const p of v.players) { re += a * Math.cos(TAU / SIZE * n * p.phase); im += a * Math.sin(TAU / SIZE * n * p.phase); } const w = Math.abs(level[i] * v.last); sum += w; gap = Math.abs(gap - w); });
  return sum > gap ? clamp((Math.hypot(re, im) - gap) / (sum - gap), 0, 1) : 0;
}

class Voice {
  constructor(id, key, vel, kind) {
    const K = KINDS[kind]; this.id = id; this.key = key; this.kind = kind; this.K = K; this.vel = vel / 127; this.age = 0; this.held = true; this.fast = false;
    this.soft = this.env = this.last = 0; this.bright = 0; this.table = clamp(Math.floor((key - LOW) / STEP), 0, BANDS - 1) * LEVELS * (SIZE + 1);
    this.players = Array.from({ length: K.players }, (_, i) => ({ phase: K.players > 1 ? Math.random() * SIZE : 0, step: 0, wander: K.drift * (Math.random() * 2 - 1), lag: (i - (K.players - 1) / 2) * .5 }));
    this.b1 = this.b2 = 0; // breath and bow noise filter
    const pan = clamp((key - 62) / 60, -.45, .45); this.left = Math.cos((pan + 1) * Math.PI / 4); this.right = Math.sin((pan + 1) * Math.PI / 4);
    this.violin = clamp((key - 50) / 14, 0, 1);
    this.even = clamp((hzOf(key) / 330) ** (kind === 'sine' ? -.45 : -.18), .5, 1.9); // so that low and high notes seem equally loud
  }
}

class Hybrid extends AudioWorkletProcessor {
  constructor() {
    super(); this.tuner = new Tuner(); this.tuner.reset(); this.voices = []; this.kind = 'sine'; this.beats = []; this.beating = ''; this.attack = .06; this.release = .35; this.wet = this.goal = 1; this.blocks = 0; this.vib = 0; this.room = 1; this.trim = null;
    this.tables = {}; for (const k in SPECTRUM) this.tables[k] = makeTables(SPECTRUM[k], sampleRate);
    this.port.onmessage = ({ data: m }) => this.message(m); this.port.postMessage({ ready: true });
  }
  message(m) {
    const T = this.tuner, now = currentTime;
    if (m.on !== undefined) {
      if (T.v.length >= 14) this.end(T.v[0].id, now);
      T.noteOn(m.on, m.key, m.vel, now); this.voices.push(new Voice(m.on, m.key, m.vel, this.kind));
    } else if (m.off !== undefined) this.end(m.off, now);
    else if (m.kind) { // change instrument under the notes that are held
      if (m.kind === this.kind) return; this.kind = m.kind;
      for (const v of this.voices.filter(v => v.held)) { v.held = false; v.fast = true; this.voices.push(new Voice(v.id, v.key, v.vel * 127, m.kind)); }
    } else if (m.reset) { for (const v of [...T.v]) this.end(v.id, now); T.reset(); T.t = now; }
    else if (m.trim) this.trim = m.trim;
    else { if ('wet' in m) this.goal = m.wet; for (const k of ['glide', 'home', 'snap', 'seven']) if (k in m) T[k] = m[k]; for (const k of ['attack', 'release']) if (k in m) this[k] = m[k]; }
  }
  end(id, now) { this.tuner.noteOff(id, now); for (const v of this.voices) if (v.id === id) v.held = false; }

  process(_, outputs) {
    const T = this.tuner, now = currentTime, L = outputs[0][0], R = outputs[0][1], cello = outputs[1][0], violin = outputs[2][0], n = L.length, dt = n / sampleRate;
    this.blocks++; if (this.blocks % 8 === 0) T.tick(now, T.v.length <= 9 || this.blocks % 40 === 0); else T.advance(now);
    this.wet += (this.goal - this.wet) * (1 - Math.exp(-dt / .03)); if (Math.abs(this.goal - this.wet) < 1e-4) this.wet = this.goal;
    this.vib += dt;
    // Leave headroom for big chords, as players in an ensemble do.
    let count = 0; for (const v of this.voices) count += v.held ? 1 : v.fast ? 0 : v.env * v.env;
    this.room += (Math.max(1, count) ** -.5 - this.room) * (1 - Math.exp(-dt / .08));
    const lam = {}; for (const t of T.v) lam[t.id] = t.lam;
    for (const v of this.voices) this.sound(v, lam[v.id], dt, n, L, R, cello, violin);
    this.voices = this.voices.filter(v => v.held || v.env > 1e-4);
    // With a long release, fade the quietest ringing notes early so that they can't pile up.
    const ringing = this.voices.filter(v => !v.held && !v.fast); if (ringing.length > 14) ringing.sort((a, b) => a.env - b.env).slice(0, ringing.length - 14).forEach(v => v.fast = true);
    if (this.blocks % 8 === 0) {
      const held = this.voices.filter(v => v.held), which = this.kind + beatName(held); if (which !== this.beating) { this.beating = which; this.beats = findBeats(held); }
      const beats = this.beats.map(b => ({ keys: b.voices.map(v => v.key), rate: Math.abs(b.voices.reduce((s, v, i) => s + b.times[i] * hzOf(v.key + (v.cents ?? 0) / 100), 0)), swell: swellOf(b) }));
      this.port.postMessage({ t: now + dt, centre: T.R * this.wet, notes: T.v.map(v => [v.id, v.key, v.lam * this.wet]), beats });
    }
    return true;
  }

  sound(v, lam, dt, n, L, R, cello, violin) {
    const K = v.K, kind = v.kind; v.age += dt; if (lam !== undefined) v.cents = lam * this.wet;
    if (v.held) v.room = this.room; // a note that rings on keeps its level, or it would swell when the others stop
    // Two smoothers in a row give an S-shaped attack. They cover 90% of the way in 3.89 time constants, and that is the time the sliders show.
    const speed = v.held ? this.attack / 3.89 * mix(1.5, .75, v.vel) : v.fast ? .03 : this.release / 3.89, a = 1 - Math.exp(-dt / speed), goal = v.held ? 1 : 0;
    v.soft += (goal - v.soft) * a; const env0 = v.env; v.env += (v.soft - v.env) * a;
    const breath = 1 + (kind === 'sine' ? 0 : .035 * Math.sin(v.age * 7.1 + v.key) * Math.sin(v.age * 2.3 + v.id));
    // A brass or bowed attack speaks up and then settles.
    const push = kind === 'brass' ? .28 * Math.exp(-v.age / .16) : kind === 'strings' ? .12 * Math.exp(-v.age / .2) : 0;
    const loud = K.gain * (K.out && this.trim ? this.trim[v.key] : v.even) * (.35 + .75 * v.vel) * breath, amp0 = v.last, amp1 = v.last = loud * v.env * (1 + push) * v.room;
    const goalBright = kind === 'brass' ? v.env * (.3 + .5 * v.vel + push) : kind === 'strings' ? v.env * (.38 + .4 * v.vel + push) : v.env * (.12 + .75 * v.vel);
    const bright0 = v.bright, bright1 = v.bright = clamp(goalBright, 0, .999) * (LEVELS - 1);
    const [depth, rate, wait] = K.vibrato, swell = clamp((v.age - wait) / .7, 0, 1) * depth;
    const scoop = kind === 'brass' ? -22 * Math.exp(-v.age / .022) : kind === 'strings' ? -7 * Math.exp(-v.age / .04) : 0;
    const table = this.tables[kind], outA = K.out ? cello : L, outB = K.out ? violin : R, gA = K.out ? Math.cos(v.violin * Math.PI / 2) : v.left, gB = K.out ? Math.sin(v.violin * Math.PI / 2) : v.right, share = 1 / Math.sqrt(K.players);
    for (const p of v.players) {
      p.wander += -p.wander * dt / .7 + K.drift * Math.sqrt(2 * dt / .7) * (Math.random() + Math.random() + Math.random() - 1.5) * 2;
      // Everyone's vibrato is nearly in step, so the intervals between notes stay put.
      const cents = v.cents + p.wander + scoop + swell * Math.sin(TAU * rate * this.vib + p.lag);
      const step1 = hzOf(v.key + cents / 100) / sampleRate * SIZE; let step = p.step || step1, ph = p.phase; const slope = (step1 - step) / n, da = (amp1 - amp0) / n, db = (bright1 - bright0) / n; let amp = amp0, bright = bright0;
      for (let i = 0; i < n; i++) {
        const k = ph | 0, f = ph - k; let y;
        if (!table) y = SINE[k] + f * (SINE[k + 1 & SIZE - 1] - SINE[k]), y *= 1.4142;
        else { const l = bright | 0, g = bright - l, at = v.table + l * (SIZE + 1) + k, up = at + SIZE + 1, y0 = table[at] + f * (table[at + 1] - table[at]), y1 = table[up] + f * (table[up + 1] - table[up]); y = y0 + g * (y1 - y0); }
        y *= amp * share; outA[i] += y * gA; outB[i] += y * gB;
        amp += da; bright += db; step += slope; ph += step; if (ph >= SIZE) ph -= SIZE;
      }
      p.step = step1; p.phase = ph;
    }
    if (kind === 'sine') return;
    // Bow, breath and tongue: noise through a resonant filter, louder at the start.
    const [centre, steady, burst, fade] = kind === 'strings' ? [2300, .035, .16, .05] : kind === 'woodwind' ? [1700, .010, .05, .03] : [850, .006, .11, .016];
    const w = 2 * Math.sin(Math.PI * centre / sampleRate), hiss = (steady + burst * Math.exp(-v.age / fade)) * amp1, saw = v.players[0];
    for (let i = 0; i < n; i++) {
      const slip = kind === 'strings' ? .5 + ((saw.phase + saw.step * i) % SIZE) / SIZE : 1; // the hair grips and slips once a cycle
      v.b1 += w * v.b2; v.b2 += w * ((Math.random() * 2 - 1) * slip - v.b1 - v.b2 * 1.1); const y = v.b2 * hiss; outA[i] += y * gA; outB[i] += y * gB;
    }
  }
}
registerProcessor('hybrid', Hybrid);
