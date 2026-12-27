// The gliding tuner for harmonic sounds, in the 2011 JavaScript that Max 8 runs, and quick enough for it.
// It matches web/js/engine.js in the project this folder comes from, and test.mjs there compares the two.
var MOVERS = 14, FIXED = 18, WIDTH2 = 144, PRIOR = .0003, INERTIA = .2, FRESH = .004; // chosen by playing 1,265 pieces of real music through the tuner
var FIVE = [[1,1], [16,15,25,24], [9,8,10,9], [6,5,32,27], [5,4], [4,3,27,20], [45,32,64,45,25,18,36,25], [3,2,40,27], [8,5], [5,3,27,16], [16,9,9,5], [15,8]];
var SEVEN = { 2: [8,7], 3: [7,6], 6: [7,5,10,7], 9: [12,7], 10: [7,4] };
var ROOTS = [[0,11.7,3.9,15.6,-13.7,-2,-9.8,2,13.7,-15.6,-3.9,-11.7], [0,11.7,-17.6,15.6,-13.7,-2,9.8,2,13.7,-15.6,17.6,-11.7], [0,4.9,3.9,15.6,-13.7,-2,-17.5,2,13.7,-15.6,-31.2,-11.7]], CHAIN = [0,-9.8,3.9,-5.9,7.8,-2,11.7,2,-7.8,5.9,-3.9,9.8]; // CHAIN: nothing but pure fifths

// Intervals of larger numbers pull less and from less far. Fifths and fourths pull most, so that others can't spoil them.
function makeWells(seven) { // interval -> [cents, depth, squared width, cents, ...]
  var all = [];
  for (var d = 0; d < 128; d++) {
    var pc = d % 12, list = FIVE[pc], w = []; if (seven && SEVEN[pc]) list = list.concat(SEVEN[pc]);
    for (var i = 0; i < list.length; i += 2) { var p = list[i], q = list[i + 1]; for (var o = (d - pc) / 12; o > 0; o--) if (q % 2 === 0) q /= 2; else p *= 2; var odd = p * q; while (odd % 2 === 0) odd /= 2; w.push(1200 * Math.log(p / q) / Math.LN2 - 100 * d, Math.pow(p * q, -.55) * (odd === 3 ? 6 : 1), Math.pow(p * q, -1.2)); }
    all.push(w);
  }
  return all;
}
var WELLS = [makeWells(false), makeWells(true)];

function Tuner() { this.glide = .15; this.home = 4; this.snap = .14; this.seven = false; this.decay = false; this.M = []; for (var i = 0; i < MOVERS + 2; i++) this.M.push([]); this.reset(); }
Tuner.prototype = {
  reset: function () { this.v = []; this.ghosts = []; this.R = 0; this.t = 0; this.mean = 0; this.known = false; this.x = []; },
  amp: function (v, t) { return this.decay ? v.a * Math.exp(-(t - v.t0) / v.tau) : v.a; },
  find: function (id) { for (var i = 0; i < this.v.length; i++) if (this.v[i].id === id) return this.v[i]; return null; },
  noteOn: function (id, key, vel, t) {
    this.advance(t);
    var v = { id: id, key: key, a: Math.pow(vel / 127, 1.2), t0: t, tau: 7 * Math.pow(2, -(key - 40) / 20), lam: null, target: 0 };
    this.v.push(v); this.solve(t, true); return v;
  },
  noteOff: function (id, t) {
    var v = this.find(id), keep = [], i; if (!v) return; this.advance(t); this.v.splice(this.v.indexOf(v), 1);
    for (i = 0; i < this.ghosts.length; i++) if (this.ghosts[i].key !== v.key) keep.push(this.ghosts[i]);
    keep.push({ key: v.key, lam: v.lam, a: this.amp(v, t) * .7 + v.a * .3, t0: t }); if (keep.length > 10) keep.shift(); this.ghosts = keep;
  },
  advance: function (t) {
    var dt = t - this.t, i, v, a, sw = 0, c = 0, keep = [], g; if (dt <= 0) return; this.t = t;
    if (this.v.length && this.known) this.R += (this.mean - this.R) * (1 - Math.exp(-dt / 1.5));
    for (i = 0; i < this.v.length; i++) { v = this.v[i]; a = this.amp(v, t); sw += a; c += a * v.lam; }
    var s = (sw ? c / sw : this.R) * (1 - Math.exp(-dt / this.home)); this.R -= s; this.mean -= s;
    for (i = 0; i < this.v.length; i++) { v = this.v[i]; v.lam -= s; v.target -= s; a = t - v.t0 <= this.snap ? Math.min(.02, this.glide) : this.glide; v.lam += (v.target - v.lam) * (a > 0 ? 1 - Math.exp(-dt / a) : 1); }
    for (i = 0; i < this.ghosts.length; i++) { g = this.ghosts[i]; g.lam -= s; if (.1 * g.a * Math.exp(-(t - g.t0) / 3) > .002) keep.push(g); }
    this.ghosts = keep;
  },
  tick: function (t, whole) { this.advance(t); if (this.v.length) this.solve(t, whole); },
  loudest: function (list) { for (var i = 1; i < list.length; i++) { var x = list[i], j = i; for (; j > 0 && list[j - 1].a < x.a; j--) list[j] = list[j - 1]; list[j] = x; } return list; }, // keeps ties in order
  remembered: function (t, list) { for (var i = 0; i < this.ghosts.length; i++) { var g = this.ghosts[i], a = .1 * g.a * Math.exp(-(t - g.t0) / 3); if (a > .004) list.push({ key: g.key, a: a, lam: g.lam }); } this.loudest(list); if (list.length > FIXED) list.length = FIXED; return list; },

  // whole: also try other harmonies than the one the notes are in. Needed when notes come and go, and now and then as they fade.
  solve: function (t, whole) {
    var all = [], fixed = [], movers = [], i, v, sw = 0, sx = 0, a;
    for (i = 0; i < this.v.length; i++) { v = this.v[i]; all.push({ key: v.key, a: Math.max(this.amp(v, t), 1e-3), lam: v.lam, v: v, fresh: t - v.t0 <= this.snap }); }
    this.loudest(all);
    for (i = 0; i < all.length; i++) (i < MOVERS || all[i].lam === null ? movers : fixed).push(all[i]);
    this.remembered(t, fixed); var x = this.settle(movers, fixed, whole);
    for (i = 0; i < movers.length; i++) { v = movers[i].v; v.target = x[i]; if (v.lam === null) v.lam = x[i]; }
    for (i = 0; i < this.v.length; i++) { a = this.amp(this.v[i], t); sw += a; sx += a * this.v[i].target; } this.mean = sx / sw; this.known = true;
  },
  // The pitch a new note would start at: first with the sounding notes held still, then letting them give way too.
  predict: function (key, t) {
    if (!this.v.length && !this.ghosts.length) return this.R;
    var held = [], i, me = { key: key, a: .66, lam: null }; for (i = 0; i < this.v.length; i++) held.push({ key: this.v[i].key, a: Math.max(this.amp(this.v[i], t), 1e-3), lam: this.v[i].lam });
    me.guess = this.settle([me], this.remembered(t, held.slice()), true)[0]; if (!held.length || held.length >= MOVERS) return me.guess;
    return this.settle([me].concat(held), this.remembered(t, []), false)[0];
  },

  settle: function (movers, fixed, whole) {
    var n = movers.length, nf = fixed.length, table = WELLS[this.seven ? 1 : 0], M = this.M, R = this.R, I = [], J = [], X = [], S = [], G = [], W = [], np = 0, i, j, k, A, B, up;
    for (i = 0; i < n; i++) { A = movers[i];
      for (j = i + 1; j < n; j++) { B = movers[j]; up = B.key >= A.key; I[np] = i; J[np] = j; X[np] = 0; S[np] = up ? 1 : -1; G[np] = A.a * B.a; W[np++] = table[up ? B.key - A.key : A.key - B.key]; }
      for (j = 0; j < nf; j++) { B = fixed[j]; up = B.key >= A.key; I[np] = i; J[np] = -1; X[np] = B.lam; S[np] = up ? 1 : -1; G[np] = A.a * B.a; W[np++] = table[up ? B.key - A.key : A.key - B.key]; } }
    var seen = {}, bestX = null, bestE = Infinity, first = Infinity, roots = 0, E, last;

    function run(x) { // settles from x. Returns null when an earlier start already led to the same choice of wells.
      last = null; E = Infinity;
      for (var it = 0; it < 7; it++) {
        var e = 0, sign = '', row, m, d, p, q, w, z, c, g, h, be, bi, xi;
        for (i = 0; i < n; i++) { row = M[i]; for (k = 0; k <= n; k++) row[k] = 0; m = movers[i]; xi = x[i]; row[i] = PRIOR; row[n] = PRIOR * R; e += PRIOR * (xi - R) * (xi - R) / WIDTH2;
          if (m.lam !== null) { g = (m.fresh ? FRESH : INERTIA) * m.a; row[i] += g; row[n] += g * m.lam; e += g * (xi - m.lam) * (xi - m.lam) / WIDTH2; } }
        for (p = 0; p < np; p++) {
          i = I[p]; j = J[p]; w = W[p]; d = ((j < 0 ? X[p] : x[j]) - x[i]) * S[p]; be = 0; bi = -1;
          for (q = 0; q < w.length; q += 3) { z = d - w[q]; z = w[q + 1] * (z * z / (WIDTH2 * w[q + 2]) - 1); if (z < be) { be = z; bi = q; } }
          if (it === 0) sign += bi < 0 ? '-' : bi;
          if (bi < 0) continue;
          g = G[p]; e += g * be; k = g * w[bi + 1] / w[bi + 2]; c = w[bi] * S[p]; row = M[i]; row[i] += k;
          if (j < 0) row[n] += k * (X[p] - c); else { row[j] -= k; row[n] -= k * c; row = M[j]; row[i] -= k; row[j] += k; row[n] += k * c; }
        }
        if (it === 0) { if (seen[sign]) return; seen[sign] = true; }
        if (e >= E - 1e-9) return;
        E = e; last = x; x = [];
        for (c = 0; c < n; c++) { p = c; for (h = c + 1; h < n; h++) if (Math.abs(M[h][c]) > Math.abs(M[p][c])) p = h; if (p !== c) { row = M[c]; M[c] = M[p]; M[p] = row; }
          for (h = c + 1; h < n; h++) { g = M[h][c] / M[c][c]; if (g) for (k = c; k <= n; k++) M[h][k] -= g * M[c][k]; } }
        for (i = n - 1; i >= 0; i--) { g = M[i][n]; for (k = i + 1; k < n; k++) g -= M[i][k] * x[k]; x[i] = g / M[i][i]; }
      }
    }
    var x = []; for (i = 0; i < n; i++) x[i] = movers[i].lam !== null ? movers[i].lam : movers[i].guess === undefined ? R : movers[i].guess;
    run(x); bestX = last; bestE = first = E; if (!whole) return bestX;
    for (roots = 0; roots < 9 && roots < n + nf; roots++) {
      var root = roots < n ? movers[roots] : fixed[roots - n], base = root.lam === null ? R : root.lam;
      for (var s = 0, tries = this.seven ? 4 : 3; s < tries; s++) { var scale = s === tries - 1 ? CHAIN : ROOTS[s]; x = []; for (i = 0; i < n; i++) x[i] = base + scale[((movers[i].key - root.key) % 12 + 12) % 12]; run(x); if (last && E < bestE - 1e-9 && E < first - .02 * Math.abs(first)) { bestE = E; bestX = last; } }
    }
    return bestX;
  }
};
