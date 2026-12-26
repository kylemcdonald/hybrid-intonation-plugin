// The device's js object: tuner.js, then this (build.mjs joins them). Max 8 runs JavaScript from 2011, so no let, =>, Map or the like.
//
// Max runs JavaScript at low priority, so notes must not wait for it. Native objects in the patch give each note a channel
// (poly 15) and send it at once, with a starting bend looked up in a list of twelve pitch classes. This code keeps
// that list current, and steers the bends of the notes that are sounding.
inlets = 1; outlets = 4; // MIDI bytes; twelve starting bends; text for the display; panic

var RANGE = 4800; // cents of a full MPE bend, 48 semitones
var RESERVED = { 6: 1, 38: 1, 64: 1, 98: 1, 99: 1, 100: 1, 101: 1 }; // MPE setup, and the pedal, which the patch handles
var NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
var tuner = new Tuner(), mix = 1, shown = '', beat = 0, stale = true, starts = '', status = 0, data = [];
var voices = []; // voice 1 to 15 -> { key, from: input channel, sent }, or null
var input = []; // what arrives on each channel
for (var c0 = 0; c0 < 16; c0++) { voices.push(null); input.push({ bend: 0, press: 0, slide: -1, keys: [] }); }

function seconds() { return max.time / 1000; }
function toBend(cents) { return Math.max(0, Math.min(16383, Math.round(8192 + cents * 8192 / RANGE))); }
function without(keys, key) { var out = []; for (var i = 0; i < keys.length; i++) if (keys[i] !== key) out.push(keys[i]); return out; }

function steer(force) { // force: a voice whose bend must be sent even if it seems unchanged
  for (var i = 0; i < tuner.v.length; i++) { var t = tuner.v[i], v = voices[t.id]; if (!v) continue;
    var b = toBend(mix * t.lam + (v.from ? input[v.from].bend : 0));
    if (b !== v.sent || t.id === force) { v.sent = b; outlet(0, [224 + t.id, b & 127, b >> 7]); } }
}

// voice, key, velocity from poly. The note itself has already gone out.
function note(voice, key, vel) {
  var now = seconds(), from = 0, i;
  if (voices[voice]) { tuner.noteOff(voice, now); voices[voice] = null; }
  if (vel > 0) {
    for (i = 0; i < 16; i++) if (input[i].keys.indexOf(key) >= 0) { from = i; break; }
    var c = input[from]; c.keys = without(c.keys, key);
    voices[voice] = { key: key, from: from, sent: -1 }; tuner.noteOn(voice, key, vel, now); steer(voice);
    outlet(0, [208 + voice, from ? c.press : 0]); // also clears pressure left on the channel by an earlier note
    if (from && c.slide >= 0) outlet(0, [176 + voice, 74, c.slide]);
  }
  stale = true;
}

function toVoices(channel, make, key) { for (var i = 1; i < 16; i++) if (voices[i] && voices[i].from === channel && (key === undefined || voices[i].key === key)) outlet(0, make(i)); }

// Every incoming MIDI byte. Only expression is handled here. Notes are remembered just long enough to learn their channel.
function raw(b) {
  if (b >= 248) return;
  if (b >= 128) { status = b < 240 ? b : 0; data = []; return; }
  if (!status) return;
  data.push(b);
  var kind = status & 240, channel = status & 15, c = input[channel];
  if (data.length < (kind === 192 || kind === 208 ? 1 : 2)) return;
  var x = data[0], y = data[1]; data = [];
  if (kind === 144 && y) { c.keys = without(c.keys, x); c.keys.push(x); if (c.keys.length > 32) c.keys.shift(); return; }
  if (kind === 128 || kind === 144) return;
  if (kind === 160) { toVoices(channel, function (i) { return [208 + i, y]; }, x); return; }
  if (kind === 192) { outlet(0, [192, x]); return; }
  if (kind === 176 && (x === 120 || x === 123)) { panic(); return; }
  if (kind === 176 && RESERVED[x]) return;
  if (!channel) { outlet(0, kind === 208 ? [kind, x] : [kind, x, y]); return; } // for every note: the master channel
  if (kind === 224) { c.bend = (x + y * 128 - 8192) * RANGE / 8192; steer(); }
  else if (kind === 208) { c.press = x; toVoices(channel, function (i) { return [208 + i, x]; }); }
  else if (x === 74) { c.slide = y; toVoices(channel, function (i) { return [176 + i, 74, y]; }); }
  else outlet(0, [176, x, y]);
}

function predict(now) { // the bend a new note would start with, per pitch class
  var list = [], mid = 60, i; if (tuner.v.length) { mid = 0; for (i = 0; i < tuner.v.length; i++) mid += tuner.v[i].key / tuner.v.length; }
  for (i = 0; i < 12; i++) list.push(toBend(mix * tuner.predict(Math.max(0, Math.min(127, i + 12 * Math.round((mid - i) / 12))), now)));
  var text = list.join(' '); if (text !== starts) { starts = text; outlet(1, list); }
}

function display() {
  var list = tuner.v.slice().sort(function (a, b) { return a.key - b.key; }).slice(0, 8), text = [];
  for (var i = 0; i < list.length; i++) { var c = Math.round(mix * list[i].lam); text.push(NAMES[list[i].key % 12] + ' ' + (c > 0 ? '+' : '') + c); }
  text = text.join('   ') || 'Play a chord'; if (text !== shown) { shown = text; outlet(2, 'set', text); }
}

function bang() { // every 20 ms
  var now = seconds(); beat++;
  // With many notes, look for other harmonies less often. New notes always look at once.
  if (tuner.v.length || tuner.ghosts.length || Math.abs(tuner.R) > .05) { tuner.tick(now, tuner.v.length <= 10 || beat % 5 === 0); steer(); if (beat % 5 === 0) stale = true; }
  if (stale) { stale = false; predict(now); }
  if (beat % 5 === 0) display();
}

function panic() { outlet(3, 'bang'); tuner.reset(); for (var i = 0; i < 16; i++) { voices[i] = null; input[i] = { bend: 0, press: 0, slide: -1, keys: [] }; } stale = true; }
function reset() { panic(); }
function wet(x) { mix = x / 100; steer(); stale = true; }
function bendtime(ms) { tuner.glide = ms / 1000; }
function returntime(ms) { tuner.home = ms >= 59999 ? Infinity : ms / 1000; }
function chordwindow(ms) { tuner.snap = ms / 1000; }
function sevenths(x) { tuner.seven = x > 0; stale = true; }
function fade(x) { tuner.decay = x > 0; stale = true; }
