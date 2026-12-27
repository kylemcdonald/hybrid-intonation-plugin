import { body, hall, bowing, NATURAL } from './rooms.js';
const $ = id => document.getElementById(id), root = document.documentElement;
const NAMES = 'C C♯ D E♭ E F F♯ G A♭ A B♭ B'.split(' '), name = k => NAMES[k % 12] + (Math.floor(k / 12) - 1), BLACK = [1, 3, 6, 8, 10];
const COLOR = NAMES.map((_, i) => `oklch(.8 .125 ${(i * 30 + 235) % 360})`); // a note has the same colour on its key and in the display
const signed = c => { const n = Math.round(c); return n > 0 ? '+' + n : n < 0 ? '−' + -n : '0'; };
const css = n => getComputedStyle(root).getPropertyValue(n).trim(), INK = css('--ink'), MUTE = css('--mute'), PANEL = css('--panel');

// ---- sound
let ctx, node, starting; const settings = { wet: 1, glide: .15, home: 4, snap: .14, seven: false, ...NATURAL.sine }; let kind = 'sine';
const code = Promise.all(['tuner.js', 'synth.js'].map(f => fetch(f).then(r => { if (!r.ok) throw Error(`Could not load ${f}`); return r.text(); }))); code.catch(() => {});
const send = m => node?.port.postMessage(m);
async function start() {
  if (navigator.audioSession) try { navigator.audioSession.type = 'playback'; } catch {} // sound even with the ring switch on silent
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); ctx.resume();
  if (!ctx.audioWorklet) throw Error('This page needs a secure (https) address and a recent browser.');
  const url = URL.createObjectURL(new Blob([(await code).join('\n')], { type: 'text/javascript' })); await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
  node = new AudioWorkletNode(ctx, 'hybrid', { numberOfInputs: 0, numberOfOutputs: 3, outputChannelCount: [2, 1, 1] });
  node.port.onmessage = ({ data }) => data.notes && heard(data);
  node.onprocessorerror = () => { $('problem').textContent = 'The sound stopped because of an error. Reload the page.'; $('intro').showModal(); };
  const filter = channels => { const b = ctx.createBuffer(2, channels[0].length, ctx.sampleRate); channels.forEach((c, i) => b.copyToChannel(c, i)); const f = ctx.createConvolver(); f.normalize = false; f.buffer = b; return f; };
  const out = new GainNode(ctx, { gain: .75 }), room = filter(hall(ctx.sampleRate)), wet = new GainNode(ctx, { gain: .22 }), guard = new DynamicsCompressorNode(ctx, { threshold: -5, knee: 5, ratio: 12, attack: .002, release: .15 });
  const level = new GainNode(ctx, { gain: .8 }); // the compressor turns everything up a little by itself
  node.connect(out, 0); ['cello', 'violin'].forEach((b, i) => { const f = filter(body(b, ctx.sampleRate)); node.connect(f, i + 1); f.connect(out); });
  out.connect(guard); out.connect(room).connect(wet).connect(guard); guard.connect(level).connect(ctx.destination);
  send({ trim: bowing() }); send({ kind }); send(settings);
}
function begin() { return starting ??= start().then(() => { $('intro').close(); }).catch(e => { starting = null; $('problem').textContent = e.message; throw e; }); }
$('start').onclick = () => begin().catch(() => {}); $('intro').addEventListener('cancel', e => { e.preventDefault(); $('start').click(); });
for (const e of ['touchend', 'pointerup', 'keydown']) addEventListener(e, () => { if (ctx && ctx.state !== 'running') ctx.resume().catch(() => {}); }, { capture: true, passive: true }); // iOS stops the sound after calls and app switches

// ---- notes: a source is a finger, a letter, a MIDI key or the example
let ids = 0, pedal = false; const held = new Map(), sustained = new Map(); // source -> { id, key }, id -> key
function press(source, key, vel = 88) {
  if (!node || key < 21 || key > 108) return; release(source);
  for (const [id, k] of sustained) if (k === key) { send({ off: id }); sustained.delete(id); }
  const id = ++ids; held.set(source, { id, key }); send({ on: id, key, vel }); dirty = true;
}
function release(source) { const n = held.get(source); if (!n) return; held.delete(source); if (pedal || latch) sustained.set(n.id, n.key); else send({ off: n.id }); dirty = true; }
function letGo() { if (pedal || latch) return; for (const id of sustained.keys()) send({ off: id }); sustained.clear(); dirty = true; }
let latch = false; const pressed = (b, on) => b.setAttribute('aria-pressed', on);
$('hold').onclick = e => { latch = !latch; pressed(e.currentTarget, latch); letGo(); };
function panic() { for (const s of [...held.keys()]) release(s); pedal = false; letGo(); }
addEventListener('blur', panic); document.addEventListener('visibilitychange', () => { if (document.hidden) { stopExample(); latch = false; pressed($('hold'), false); panic(); } });

// ---- controls. The four tuning ranges curve the same way as in the plugin.
const NEVER = 60, curve = (lo, hi, middle) => { const k = Math.log(.5) / Math.log((middle - lo) / (hi - lo)); return { to: p => lo + (hi - lo) * p ** (1 / k), from: v => ((v - lo) / (hi - lo)) ** k }; };
const time = v => v >= NEVER * .999 ? 'Never' : v < .9995 ? Math.round(v * 1000) + ' ms' : v.toFixed(v < 10 ? 2 : 1) + ' s';
const RANGE = { wet: { to: p => p, from: v => v, text: v => Math.round(v * 100) + '%' }, glide: { ...curve(0, 5, .3), text: time }, home: { ...curve(.1, NEVER, 4), text: time }, snap: { ...curve(0, 1, .2), text: time }, attack: { ...curve(.005, 3, .2), text: time }, release: { ...curve(.02, 6, .5), text: time } };
const inputs = Object.fromEntries([...document.querySelectorAll('#dials input')].map(i => [i.dataset.id, i])), defaults = { ...settings }, moved = new Set(); // attack and release follow the instrument until you move them
function show(id) { const i = inputs[id], p = RANGE[id].from(settings[id] === Infinity ? NEVER : settings[id]); i.value = p; i.style.setProperty('--at', p * 100 + '%'); const text = RANGE[id].text(settings[id]); i.parentElement.querySelector('output').textContent = text; i.setAttribute('aria-valuetext', text); }
function set(id, v) { settings[id] = id === 'home' && v >= NEVER * .999 ? Infinity : v; show(id); send({ [id]: settings[id] }); if (id === 'wet') pressed($('equal'), v === 0); }
for (const [id, i] of Object.entries(inputs)) { i.oninput = () => { moved.add(id); set(id, RANGE[id].to(+i.value)); }; i.ondblclick = () => { moved.delete(id); set(id, NATURAL[kind][id] ?? defaults[id]); }; i.onkeydown = e => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key]; if (d) { e.preventDefault(); moved.add(id); set(id, RANGE[id].to(Math.min(1, Math.max(0, +i.value + d * .02)))); } }; show(id); }
let before = 1; $('equal').onclick = () => { if (settings.wet > 0) { before = settings.wet; set('wet', 0); } else set('wet', before); };
$('seven').onclick = e => { settings.seven = !settings.seven; pressed(e.currentTarget, settings.seven); send({ seven: settings.seven }); };
const sounds = [...$('sounds').children]; function choose(k) { kind = k; sounds.forEach(b => pressed(b, b.dataset.kind === k)); send({ kind }); for (const id of ['attack', 'release']) if (!moved.has(id)) set(id, NATURAL[k][id]); }
for (const b of sounds) b.onpointerdown = b.onclick = () => choose(b.dataset.kind); choose(kind);

// ---- example: common tones are held, so you can watch them bend as the chord changes around them
const CHORDS = [[48, 55, 60, 64], [52, 57, 60, 64], [53, 57, 60, 65], [50, 55, 59, 65], [48, 55, 60, 64], [48, 57, 60, 64], [50, 57, 60, 65], [50, 55, 59, 67], [52, 55, 60, 67]]; let playing = null;
function stopExample() { if (!playing) return; clearTimeout(playing.timer); playing = null; for (const s of [...held.keys()]) if (String(s).startsWith('e')) release(s); pressed($('example'), false); $('example').textContent = 'Play example'; }
function playExample() { playing = { i: 0 }; pressed($('example'), true); $('example').textContent = 'Stop example';
  const next = () => { const chord = CHORDS[playing.i++ % CHORDS.length]; for (const s of [...held.keys()]) if (String(s)[0] === 'e' && !chord.includes(+s.slice(1))) release(s); for (const k of chord) if (!held.has('e' + k)) press('e' + k, k, 80); playing.timer = setTimeout(next, 2300); }; next(); }
$('example').onclick = () => playing ? stopExample() : playExample();

// ---- computer keys, laid out as in Ableton Live
const LETTERS = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16 }, LABEL = Object.fromEntries(Object.entries(LETTERS).map(([c, n]) => [n, c === 'Semicolon' ? ';' : c.slice(3)]));
addEventListener('keydown', async e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code in LETTERS) { if (e.repeat) return; if (!node) { if (e.isTrusted) await begin().catch(() => {}); return; } press(e.code, typing() + LETTERS[e.code]); }
  else if (!node) return; else if (e.code === 'KeyZ') shift(-7); else if (e.code === 'KeyX') shift(7);
  else if (e.code === 'Space') { e.preventDefault(); pedal = true; }
});
addEventListener('keyup', e => { if (e.code === 'Space' && node) { e.preventDefault(); pedal = false; letGo(); } else release(e.code); });

// ---- MIDI keyboards, where the browser allows them
if (navigator.requestMIDIAccess) { const b = $('midi'); b.hidden = matchMedia('(pointer: coarse)').matches;
  b.onclick = async () => { try { const m = await navigator.requestMIDIAccess(), wire = () => { for (const i of m.inputs.values()) i.onmidimessage = ({ data: [s, k, v] }) => { const c = s & 240; if (c === 144 && v) press('m' + k, k, v); else if (c === 128 || c === 144) release('m' + k); else if (c === 176 && k === 64) { pedal = v >= 64; letGo(); } }; b.textContent = m.inputs.size ? 'MIDI is on' : 'Plug in a MIDI keyboard'; }; m.onstatechange = wire; wire(); } catch { b.textContent = 'MIDI was refused'; } }; }

// ---- the keyboard, sized like a real one: between a mini key (18 mm) and a piano key (23.5 mm)
const touch = matchMedia('(pointer: coarse)').matches, iPad = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), small = Math.min(screen.width, screen.height), large = Math.max(screen.width, screen.height), phone = touch && small < 600;
root.classList.toggle('touch', touch); document.querySelector('.pad').hidden = !iPad; document.querySelector('.desk').hidden = touch;
// CSS pixels in a millimetre. Browsers don't say, but Apple's screens come in few densities. iPads have 132 points an inch, the mini 163.
const PER_MM = (iPad ? (small === 744 ? 163 : 132) : phone ? 158 : touch && !/Windows|Mac/.test(navigator.platform) ? 160 : 110) / 25.4;
const MIN = 18, MAX = 23.5; let base = 28, layout = [], whiteWidth = 100, count = 12, high = 200, dirty = true; // base: leftmost white key, counted from C-1. 28 is C3
const whiteKey = i => Math.floor(i / 7) * 12 + [0, 2, 4, 5, 7, 9, 11][(i % 7 + 7) % 7], typing = () => whiteKey(Math.ceil(base / 7) * 7 + (count > 20 ? 7 : 0));
const LEAN = { 1: -.09, 3: .09, 6: -.13, 8: 0, 10: .13 }; // black keys don't sit exactly between their neighbours
function arrange() {
  const w = innerWidth, mm = w / PER_MM; count = Math.max(phone ? 8 : 5, Math.floor(mm / MIN)); whiteWidth = w / count; // as many keys as fit without getting smaller than a mini keyboard's
  if (whiteWidth / PER_MM > MAX) whiteWidth = w / ++count;
  high = Math.round(Math.min(innerHeight * (innerHeight < 480 ? .42 : innerWidth > innerHeight ? .38 : .3), 105 * PER_MM)); $('keys').style.height = high + 'px';
  base = Math.max(14, Math.min(63 - count, base)); layout = [];
  for (let i = 0; i < count; i++) layout.push({ key: whiteKey(base + i), x: i * whiteWidth, w: whiteWidth, h: high });
  for (let i = 0; i <= count; i++) { const k = whiteKey(base + i) - 1; if (BLACK.includes(k % 12)) { const bw = whiteWidth * .58; layout.push({ key: k, x: (i + LEAN[k % 12]) * whiteWidth - bw / 2, w: bw, h: high * .63, black: true }); } }
  dirty = true;
}
function shift(n) { base += n; arrange(); }
$('down').onclick = () => shift(-7); $('up').onclick = () => shift(7); addEventListener('resize', arrange); arrange();
const keys = $('keys'), fingers = new Map();
function under(e) { const r = keys.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, on = k => x >= k.x && x < k.x + k.w && y < k.h; const k = layout.find(k => k.black && on(k)) ?? layout.find(k => !k.black && x >= k.x && x < k.x + k.w); return k && { key: k.key, vel: Math.round(66 + 44 * Math.min(1, Math.max(0, y / k.h))) }; } // nearer the front edge is louder
keys.onpointerdown = e => { e.preventDefault(); if (e.button) return; keys.setPointerCapture(e.pointerId); const k = under(e); if (!k) return; if (latch) { const old = [...sustained].find(([, key]) => key === k.key); if (old) { send({ off: old[0] }); sustained.delete(old[0]); dirty = true; return; } } fingers.set(e.pointerId, k.key); press(e.pointerId, k.key, k.vel); };
keys.onpointermove = e => { if (!fingers.has(e.pointerId)) return; const k = under(e); if (k && k.key !== fingers.get(e.pointerId)) { fingers.set(e.pointerId, k.key); press(e.pointerId, k.key, k.vel); } };
keys.onpointerup = keys.onpointercancel = e => { fingers.delete(e.pointerId); release(e.pointerId); };
keys.addEventListener('touchstart', e => e.preventDefault(), { passive: false }); for (const e of ['gesturestart', 'contextmenu', 'dblclick']) document.addEventListener(e, e => e.preventDefault());

function surface(cv, w, h) { const r = Math.min(3, devicePixelRatio || 1), W = Math.round(w * r), H = Math.round(h * r); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; } const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); return g; }
function drawKeys() {
  const g = surface(keys, innerWidth, high), on = new Map(now.map(v => [v[1], v[2]])), letters = !touch, from = typing(); g.textAlign = 'center';
  for (const k of layout) {
    const lit = on.has(k.key), r = k.black ? 4 : 6; g.beginPath(); g.roundRect(k.x + .75, -8, k.w - 1.5, k.h + (k.black ? 8 : 4), [0, 0, r, r]);
    g.fillStyle = lit ? COLOR[k.key % 12] : k.black ? '#101715' : '#f4f6f5'; g.fill(); if (k.black) { g.strokeStyle = '#0a0f0e'; g.lineWidth = 1.5; g.stroke(); }
    const x = k.x + k.w / 2; g.fillStyle = lit ? '#0c1613' : k.black ? '#8d9c96' : '#5d6c66';
    if (lit) { g.font = `700 ${Math.min(22, k.w * .34)}px Schibsted`; g.fillText(signed(on.get(k.key)), x, k.h - (k.black ? 14 : 40)); }
    if (!k.black && (k.key % 12 === 0 || lit)) { g.font = '500 14px Schibsted'; g.fillText(name(k.key), x, k.h - 16); }
    const l = LABEL[k.key - from]; if (letters && l && !lit) { g.font = '600 15px Schibsted'; g.fillText(l, x, k.h - (k.black ? 14 : 38)); }
  }
}

// ---- the display: cents from equal temperament, newest at the right, as on the explainer page
let now = [], last = 0, centre = 0; const beats = []; const lines = new Map(), drift = []; let limit = 22;
function heard(m) {
  last = m.t; centre = m.centre; now = m.notes; beats.push(m); while (beats[0].t < m.t - 1) beats.shift(); const live = new Set();
  for (const [id, key, c] of m.notes) { live.add(id); let l = lines.get(id); if (!l) lines.set(id, l = { key, pts: [] }); l.pts.push([m.t, c]); }
  for (const [id, l] of lines) { l.on = live.has(id); if (!l.on && l.pts.at(-1)[0] < m.t - 40) lines.delete(id); }
  drift.push([m.t, centre]); while (drift[0][0] < m.t - 40) drift.shift(); if (now.length) dirty = true;
}
// The simplest whole numbers the sounding frequencies stand in, to within three cents. Only 2, 3, 5 and 7 count as building blocks, as in the tuner.
const plain = n => { for (const p of [2, 3, 5, 7]) while (n % p === 0) n /= p; return n === 1; };
function ratio(notes) {
  const u = [...new Map(notes.map(n => [n[1], n])).values()].sort((a, b) => a[1] - b[1]); if (u.length < 2) return ''; const f = u.map(n => 2 ** ((n[1] - u[0][1]) / 12 + (n[2] - u[0][2]) / 1200));
  for (let d = 1; d <= 24; d++) { const whole = f.map(x => Math.round(x * d)); if (whole.every((n, i) => n && plain(n) && Math.abs(1200 * Math.log2(n / (f[i] * d))) < 3)) return whole.join(' : '); }
  return '';
}
function drawTrace() {
  const cv = $('trace'), w = cv.clientWidth, h = cv.clientHeight, g = surface(cv, w, h), t = ctx ? Math.max(last, Math.min(ctx.currentTime, last + .1)) : 0, L = 50, R = w - (w < 500 ? 78 : 104), pace = Math.max(45, (R - L) / 12), oldest = t - (R - L) / pace;
  let far = 16; for (const l of lines.values()) for (const p of l.pts) if (p[0] > oldest) far = Math.max(far, Math.abs(p[1])); for (const p of drift) if (p[0] > oldest) far = Math.max(far, Math.abs(p[1])); limit += (far + 6 - limit) * .08;
  const X = s => R - (t - s) * pace, Y = c => h / 2 - c / limit * (h / 2 - 12), grid = limit > 90 ? 50 : limit > 45 ? 20 : h < 170 ? 20 : 10;
  g.font = '14px Schibsted'; g.textBaseline = 'middle'; g.textAlign = 'right'; g.lineWidth = 1;
  for (let c = -Math.floor(limit / grid) * grid; c <= limit; c += grid) { g.strokeStyle = c ? '#2b3a35' : '#5b6e67'; g.beginPath(); g.moveTo(L, Y(c)); g.lineTo(R, Y(c)); g.stroke(); g.fillStyle = MUTE; g.fillText(signed(c) + '¢', L - 8, Y(c)); }
  g.save(); g.beginPath(); g.rect(L, 0, R - L + 8, h); g.clip(); g.lineJoin = 'round'; g.lineCap = 'round';
  const path = pts => { g.beginPath(); let first = true; for (const [s, c] of pts) { if (s < oldest - .1) continue; first ? g.moveTo(X(s), Y(c)) : g.lineTo(X(s), Y(c)); first = false; } g.stroke(); };
  g.strokeStyle = INK; g.globalAlpha = .45; g.lineWidth = 1.5; g.setLineDash([2, 5]); path(drift); g.setLineDash([]);
  for (const l of lines.values()) { g.strokeStyle = COLOR[l.key % 12]; g.globalAlpha = l.on ? 1 : .6; g.lineWidth = l.on ? 3.5 : 2.5; path(l.pts); const [s, c] = l.pts[0]; if (s > oldest) { g.fillStyle = COLOR[l.key % 12]; g.beginPath(); g.arc(X(s), Y(c), 4.5, 0, 7); g.fill(); } }
  g.restore(); g.globalAlpha = 1; g.textAlign = 'left';
  // Labels at the right edge, pushed apart where they would overlap
  const tags = now.map(([, k, c]) => ({ k, c, y: Y(c) })).sort((a, b) => a.y - b.y || b.k - a.k), gap = Math.min(21, (h - 16) / Math.max(1, tags.length)); for (let n = 0; n < 12; n++) for (let i = 1; i < tags.length; i++) { const d = gap - (tags[i].y - tags[i - 1].y); if (d > .01) { tags[i].y += d / 2; tags[i - 1].y -= d / 2; } }
  if (tags.length) { const up = Math.min(0, h - 12 - tags.at(-1).y); tags.forEach(q => q.y += up); const down = Math.max(0, 12 - tags[0].y); tags.forEach(q => q.y += down); }
  for (const q of tags) { g.strokeStyle = g.fillStyle = COLOR[q.k % 12]; g.lineWidth = 1; g.beginPath(); g.moveTo(R + 5, Y(q.c)); g.lineTo(R + 14, q.y); g.stroke(); g.beginPath(); g.arc(R, Y(q.c), 5, 0, 7); g.fill(); g.font = `650 ${Math.max(9, Math.min(w < 500 ? 13 : 16, gap))}px Schibsted`; g.fillText(`${name(q.k)} ${signed(q.c)}`, R + 18, q.y + 1); }
  if (!now.length && !lines.size) { g.fillStyle = MUTE; g.textAlign = 'center'; g.font = '16px Schibsted'; g.fillText('Hold a chord to see how far each note bends', (L + R) / 2, h / 2 - 16); }
  drawBeats(g, w, h, L, R);
  const r = h < 110 ? '' : ratio(now); $('chord').innerHTML = r ? '<small>Frequencies</small> ' + r : '';
}
// Circles that swell with the beating, in step with the sound that is leaving the speaker now. The ring is the loudest point.
function drawBeats(g, w, h, L, R) {
  const t = ctx ? ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) : 0; let i = beats.findLastIndex(m => m.t <= t); if (i < 0) i = 0; const a = beats[i], b = beats[i + 1]; if (!a || !now.length) return;
  const r = h < 110 ? 9 : 13, size = w < 500 ? 13 : 15; let y = h - r - (h < 110 ? 6 : 12), rows = 1; const text = q => q.rate < .05 ? 'still' : q.rate.toFixed(1) + '/s'; let x = L + 8; g.textAlign = 'left'; g.textBaseline = 'middle';
  const show = a.beats.filter(q => q.rate <= 20); if (!show.length) return;
  if (w >= 500) { g.font = '500 14px Schibsted'; const wide = g.measureText('Beats').width; g.fillStyle = PANEL; g.fillRect(x - 6, y - r - 4, wide + 14, 2 * r + 8); g.fillStyle = MUTE; g.fillText('Beats', x, y + 1); x += wide + 12; }
  for (const q of show) {
    const names = q.keys.map(k => name(k).replace(/-?\d+$/, '')).join('–'), next = b?.beats.find(o => o.keys.join() === q.keys.join()), part = next ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0, swell = q.swell + ((next?.swell ?? q.swell) - q.swell) * part;
    g.font = `650 ${size}px Schibsted`; const one = g.measureText(names + ' ').width, wide = one + g.measureText('88.8/s').width; if (x + 2 * r + 8 + wide > R) { if (h < 200 || ++rows > 2) break; x = L + 8; y -= 2 * r + 8; }
    g.fillStyle = PANEL; g.fillRect(x - 6, y - r - 4, 2 * r + wide + 22, 2 * r + 8);
    g.strokeStyle = MUTE; g.lineWidth = 1; g.beginPath(); g.arc(x + r, y, r, 0, 7); g.stroke(); g.fillStyle = INK; g.beginPath(); g.arc(x + r, y, 2 + (r - 2) * swell, 0, 7); g.fill();
    g.fillText(names, x + 2 * r + 8, y + 1); g.fillStyle = MUTE; g.fillText(text(q), x + 2 * r + 8 + one, y + 1); x += 2 * r + wide + 24;
  }
}
function frame() { drawTrace(); if (dirty) { drawKeys(); dirty = now.length > 0; } requestAnimationFrame(frame); }
document.fonts.ready.then(() => dirty = true); $('intro').showModal(); frame();
window.hybrid = { get notes() { return now; }, get beats() { return beats.at(-1)?.beats ?? []; }, get ctx() { return ctx; }, get key() { return { mm: whiteWidth / PER_MM, count }; } }; // for the browser test
