// The parts of the sound that don't depend on the note: a cello's and a violin's body, and the hall. Each is an impulse response
// worked out from a list of resonances, not a recording.
function random(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// The strong low resonances (Hz, sharpness, strength), then many weak ones. The bridge lifts those around "hill".
const DIRECT = .3; // what the string's push gives off at any pitch, between resonances too
const BODIES = {
  cello: { seed: 7, low: [[98, 9, .9], [147, 11, .8], [182, 12, 1], [226, 14, .85], [290, 16, .7], [370, 18, .7], [450, 20, .7]], from: 520, gap: 42, hill: 1300, roll: 2300 },
  violin: { seed: 21, low: [[205, 7, .6], [275, 8, .7], [400, 12, .7], [462, 17, .95], [548, 18, 1], [700, 18, .65], [860, 20, .7], [1000, 22, .7]], from: 1120, gap: 62, hill: 2500, roll: 3700 },
};
function resonances(name) { // Hz, sharpness, strength to the left and to the right
  const B = BODIES[name], rnd = random(B.seed), modes = B.low.map(m => [...m, 1]);
  for (let f = B.from; f < 9500; f += B.gap * (.6 + .8 * rnd()) * (f / B.from) ** .35) modes.push([f, 26 + 14 * rnd(), (.42 + .75 * Math.exp(-((Math.log2(f / B.hill) / .6) ** 2))) * (.55 + .9 * rnd()) * Math.min(1, (B.roll / f) ** 1.6), rnd() < .5 ? -1 : 1]);
  // High resonances point in different directions, which spreads the sound.
  return modes.map(([f, q, a, sign]) => { const wide = Math.min(1, f / 2500); return [f, q, a * sign * (1 + wide * (rnd() - .5) * 1.5), a * sign * (1 + wide * (rnd() - .5) * 1.5)]; });
}
export function body(name, rate) {
  const n = Math.round(rate * .3), out = [new Float32Array(n), new Float32Array(n)];
  for (const [f, q, l, r] of resonances(name)) {
    const fall = Math.PI * f / q / rate, w = 2 * Math.PI * f / rate;
    for (let i = 0; i < n; i++) { const e = Math.exp(-fall * i); if (e < 1e-4) break; const y = 2 * fall * e * Math.sin(w * i); out[0][i] += l * y; out[1][i] += r * y; }
  }
  out[0][0] += DIRECT; out[1][0] += DIRECT;
  return out;
}
// How hard to bow each key so that notes on a strong resonance don't jump out. Players do this without thinking.
export function bowing() {
  const all = ['cello', 'violin'].map(resonances), out = new Float32Array(128).fill(1);
  const through = (modes, f, side) => { let re = DIRECT, im = 0; for (const m of modes) { const a = Math.PI * m[0] / m[1], w = 2 * Math.PI * m[0], x = 2 * Math.PI * f, c = a * a + w * w - x * x, d = 2 * a * x, g = 2 * a * w * m[side] / (c * c + d * d); re += g * c; im -= g * d; } return [re, im]; };
  for (let key = 24; key < 108; key++) {
    const hz = 440 * 2 ** ((key - 69) / 12), blend = Math.min(1, Math.max(0, (key - 50) / 14)) * Math.PI / 2, share = [Math.cos(blend), Math.sin(blend)]; let power = 0;
    for (let n = 1; n * hz < 12000 && n < 60; n++) for (const side of [2, 3]) { const [p, q] = all.map(m => through(m, n * hz, side)), a = 1 / n / (1 + (n * hz / 3500) ** 2) ** .75; power += a * a * ((share[0] * p[0] + share[1] * q[0]) ** 2 + (share[0] * p[1] + share[1] * q[1]) ** 2); }
    out[key] = Math.min(6, Math.max(.25, (power / 1.2) ** -.42 * (hz / 330) ** -.15));
  }
  return out;
}
export function hall(rate, seconds = 2.1) {
  const rnd = random(3), n = Math.round(rate * seconds), out = [new Float32Array(n), new Float32Array(n)];
  for (const d of out) {
    let low = 0, rumble = 0, power = 0;
    for (let i = 0; i < n; i++) { const t = i / rate, dark = .55 * Math.exp(-t * 2.6) + .06, start = Math.min(1, Math.max(0, (t - .012) / .05)); low += dark * (rnd() * 2 - 1 - low); rumble += .02 * (low - rumble); d[i] = (low - rumble) * start * Math.exp(-6.9 * t / seconds) / Math.sqrt(dark); }
    for (let k = 0; k < 9; k++) d[Math.round(rate * (.007 + .055 * rnd()))] += (rnd() < .5 ? -1 : 1) * .9 * (1 - k / 11);
    for (const x of d) power += x * x; const g = 1 / Math.sqrt(power); for (let i = 0; i < n; i++) d[i] *= g;
  }
  return out;
}

// How long each instrument takes to speak and to fade, in seconds, until the sliders are moved
export const NATURAL = { sine: { attack: .06, release: .35 }, strings: { attack: .16, release: .39 }, woodwind: { attack: .08, release: .18 }, brass: { attack: .09, release: .23 } };
