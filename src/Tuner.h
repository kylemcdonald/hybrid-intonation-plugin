// The gliding tuner for harmonic sounds, with fixed storage so it can run on the audio thread.
// It is a port of a JavaScript engine (web/js/engine.js in the project this folder comes from). tools/plugin_parity.mjs
// there checks that both give the same pitches. Change them together.
//
// Each pair of notes has "wells" at the just ratios p:q. The larger the numbers, the shallower and narrower the well, and
// fifths and fourths are deepest. The tuner drops the notes into wells and, where the wells disagree, settles for least
// squares. The depths and widths were chosen by playing 1,265 pieces of real music through the tuner.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <limits>
#include <utility>
#include <vector>

namespace hybrid {

struct Well { double c, k, w2; };          // cents away from equal temperament, depth, squared width
struct Wells { std::array<Well, 6> w; int n = 0; };

struct Options {
  double glide = .15;                      // seconds, held notes moving to a new target
  double home = 4;                         // seconds, everything returning to equal temperament; infinity = never
  double snap = .14;                       // seconds after its attack that a note still jumps to a new target
  bool seven = false, decay = false;       // allow ratios of 7; assume notes fade like a piano's
};

class Tuner {
public:
  static constexpr int maxVoices = 32, maxGhosts = 10, maxMovers = 16, maxFixed = 18;
  struct Voice { int id, key; double a, t0, tau, lam, target; bool tuned; };
  Options o;

  Tuner() {
    for (int d = 0; d < 128; ++d) for (int s = 0; s < 2; ++s) table[s][(size_t) d] = makeWells(d, s == 1);
  }
  void reset() { nv = ng = 0; R = t = mean = 0; hasMean = false; }
  int size() const { return nv; }
  const Voice& operator[](int i) const { return v[(size_t) i]; }
  double centre() const { return R; }

  void noteOn(int id, int key, int vel, double time) {
    advance(time);
    if (nv == maxVoices) noteOff(v[0].id, time);
    v[(size_t) nv++] = { id, key, std::pow(vel / 127.0, 1.2), time, 7 * std::pow(2.0, -(key - 40) / 20.0), 0, 0, false };
    solve(time);
  }
  void noteOff(int id, double time) {
    int i = 0; while (i < nv && v[(size_t) i].id != id) ++i;
    if (i == nv) return;
    advance(time);
    const Voice x = v[(size_t) i];
    std::move(v.begin() + i + 1, v.begin() + nv, v.begin() + i); --nv;
    dropGhosts([&](const Ghost& g) { return g.key == x.key; });
    if (ng == maxGhosts) { std::move(ghosts.begin() + 1, ghosts.begin() + ng, ghosts.begin()); --ng; }
    ghosts[(size_t) ng++] = { x.key, x.lam, amp(x, time) * .7 + x.a * .3, time };
  }
  void tick(double time) { advance(time); if (nv) solve(time); }

  void advance(double time) {
    const double dt = time - t; if (dt <= 0) return; t = time;
    if (nv && hasMean) R += (mean - R) * (1 - std::exp(-dt / 1.5));
    double sw = 0, c = 0; for (int i = 0; i < nv; ++i) { const double a = amp(v[(size_t) i], t); sw += a; c += a * v[(size_t) i].lam; }
    const double s = (sw > 0 ? c / sw : R) * (1 - std::exp(-dt / o.home));
    R -= s; mean -= s;
    for (int i = 0; i < ng; ++i) ghosts[(size_t) i].lam -= s;
    for (int i = 0; i < nv; ++i) {
      auto& x = v[(size_t) i]; x.lam -= s; x.target -= s;
      const double tau = t - x.t0 <= o.snap ? std::min(.02, o.glide) : o.glide;
      x.lam += (x.target - x.lam) * (tau > 0 ? 1 - std::exp(-dt / tau) : 1);
    }
    dropGhosts([&](const Ghost& g) { return ghostAmp(g) <= .002; });
  }

private:
  static constexpr double memory = .1, tauMemory = 3, prior = .0003, inertia = .2, fresh = .004, width2 = 144; // fresh: inertia of notes that still jump
  struct Ghost { int key; double lam, a, t0; };
  struct Node { int key; double a, lam; bool tuned; int voice; double pull; };
  struct Pair { int i, j; double x, s, g; const Wells* w; };
  using X = std::array<double, maxMovers>;

  std::array<Wells, 128> table[2];
  std::array<Voice, maxVoices> v {}; int nv = 0;
  std::array<Ghost, maxGhosts> ghosts {}; int ng = 0;
  double R = 0, t = 0, mean = 0; bool hasMean = false;
  std::array<Pair, maxMovers * (maxMovers - 1) / 2 + maxMovers * maxFixed> pairs;
  double M[maxMovers][maxMovers + 1];

  double amp(const Voice& x, double time) const { return x.a * (o.decay ? std::exp(-(time - x.t0) / x.tau) : 1); }
  double ghostAmp(const Ghost& g) const { return memory * g.a * std::exp(-(t - g.t0) / tauMemory); }
  template <class F> void dropGhosts(F f) { ng = (int) (std::remove_if(ghosts.begin(), ghosts.begin() + ng, f) - ghosts.begin()); }

  static Wells makeWells(int d, bool seven) {
    using L = std::vector<std::pair<int, int>>;
    static const L five[12] = { {{1,1}}, {{16,15},{25,24}}, {{9,8},{10,9}}, {{6,5},{32,27}}, {{5,4}}, {{4,3},{27,20}},
      {{45,32},{64,45},{25,18},{36,25}}, {{3,2},{40,27}}, {{8,5}}, {{5,3},{27,16}}, {{16,9},{9,5}}, {{15,8}} };
    static const L sevens[12] = { {}, {}, {{8,7}}, {{7,6}}, {}, {}, {{7,5}}, {}, {}, {{12,7}}, {{7,4}}, {} };
    L list = five[d % 12];
    if (seven) { list.insert(list.end(), sevens[d % 12].begin(), sevens[d % 12].end()); if (d % 12 == 6) list.push_back({10,7}); }
    Wells out;
    for (auto [p0, q0] : list) {
      double p = p0, q = q0;
      for (int i = 0; i < d / 12; ++i) { if (std::fmod(q, 2.0) == 0) q /= 2; else p *= 2; }
      double odd = p * q; while (std::fmod(odd, 2.0) == 0) odd /= 2;
      out.w[(size_t) out.n++] = { 1200 * std::log2(p / q) - 100 * d, std::pow(p * q, -.55) * (odd == 3 ? 6 : 1), width2 * std::pow(p * q, -1.2) };
    }
    return out;
  }

  template <class A> static void sortLoudest(A& a, int n) { // stable, no allocation
    for (int i = 1; i < n; ++i) { auto x = a[(size_t) i]; int j = i; for (; j > 0 && a[(size_t) j - 1].a < x.a; --j) a[(size_t) j] = a[(size_t) j - 1]; a[(size_t) j] = x; }
  }

  bool gauss(int n, X& x) {
    for (int c = 0; c < n; ++c) {
      int p = c; for (int r = c + 1; r < n; ++r) if (std::abs(M[r][c]) > std::abs(M[p][c])) p = r;
      if (p != c) for (int k = 0; k <= n; ++k) std::swap(M[c][k], M[p][k]);
      if (M[c][c] == 0) return false;
      for (int r = c + 1; r < n; ++r) { const double f = M[r][c] / M[c][c]; if (f != 0) for (int k = c; k <= n; ++k) M[r][k] -= f * M[c][k]; }
    }
    for (int i = n - 1; i >= 0; --i) { double s = M[i][n]; for (int k = i + 1; k < n; ++k) s -= M[i][k] * x[(size_t) k]; x[(size_t) i] = s / M[i][i]; }
    return true;
  }

  void solve(double time) {
    if (!nv) return;
    std::array<Node, maxVoices> all; std::array<Node, maxMovers> mov; std::array<Node, maxVoices + maxGhosts> fix; int n = 0, nf = 0;
    for (int i = 0; i < nv; ++i) { const auto& x = v[(size_t) i]; all[(size_t) i] = { x.key, std::max(amp(x, time), 1e-3), x.lam, x.tuned, i, time - x.t0 <= o.snap ? fresh : inertia }; }
    sortLoudest(all, nv);
    // The 14 loudest notes can move. Quieter ones hold still, except one that has just started and has no pitch yet.
    for (int i = 0; i < nv; ++i) { const auto& m = all[(size_t) i]; if (i < 14 || (!m.tuned && n < maxMovers)) mov[(size_t) n++] = m; else fix[(size_t) nf++] = m; }
    for (int i = 0; i < ng; ++i) { const auto& g = ghosts[(size_t) i]; const double a = memory * g.a * std::exp(-(time - g.t0) / tauMemory); if (a > .004) fix[(size_t) nf++] = { g.key, a, g.lam, true, -1, 0 }; }
    sortLoudest(fix, nf); nf = std::min(nf, maxFixed);

    int np = 0; const auto& wells = table[o.seven ? 1 : 0];
    auto add = [&](int i, int j, const Node& A, const Node& B) {
      pairs[(size_t) np++] = { i, j, j < 0 ? B.lam : 0, B.key >= A.key ? 1.0 : -1.0, A.a * B.a, &wells[(size_t) std::abs(B.key - A.key)] }; };
    for (int i = 0; i < n; ++i) { for (int j = i + 1; j < n; ++j) add(i, j, mov[(size_t) i], mov[(size_t) j]); for (int f = 0; f < nf; ++f) add(i, -1, mov[(size_t) i], fix[(size_t) f]); }

    auto run = [&](X x, X& best) {
      double E = std::numeric_limits<double>::infinity();
      for (int it = 0; it < 7; ++it) {
        double e = 0;
        for (int i = 0; i < n; ++i) {
          const auto& m = mov[(size_t) i]; const double xi = x[(size_t) i];
          std::fill(M[i], M[i] + n + 1, 0.0); M[i][i] += prior; M[i][n] += prior * R; e += prior * (xi - R) * (xi - R) / width2;
          if (m.tuned) { const double pull = m.pull * m.a; M[i][i] += pull; M[i][n] += pull * m.lam; e += pull * (xi - m.lam) * (xi - m.lam) / width2; }
        }
        for (int q = 0; q < np; ++q) {
          const auto& p = pairs[(size_t) q]; const double D = ((p.j < 0 ? p.x : x[(size_t) p.j]) - x[(size_t) p.i]) * p.s;
          const Well* bi = nullptr; double be = 0;
          for (int i = 0; i < p.w->n; ++i) { const auto& w = p.w->w[(size_t) i]; const double d = D - w.c, z = w.k * (d * d / w.w2 - 1); if (z < be) { be = z; bi = &w; } }
          if (!bi) continue;
          e += p.g * be; const double k = p.g * bi->k * width2 / bi->w2, c = bi->c * p.s;
          M[p.i][p.i] += k;
          if (p.j < 0) M[p.i][n] += k * (p.x - c);
          else { M[p.i][p.j] -= k; M[p.j][p.i] -= k; M[p.j][p.j] += k; M[p.i][n] -= k * c; M[p.j][n] += k * c; }
        }
        if (e >= E - 1e-9) break;
        E = e; best = x; if (!gauss(n, x)) break;
      }
      return E;
    };

    static constexpr double fifths[12] = {0,-9.8,3.9,-5.9,7.8,-2,11.7,2,-7.8,5.9,-3.9,9.8}; // a chain of pure fifths
    static constexpr double roots[3][12] = { {0,11.7,3.9,15.6,-13.7,-2,-9.8,2,13.7,-15.6,-3.9,-11.7}, {0,11.7,-17.6,15.6,-13.7,-2,9.8,2,13.7,-15.6,17.6,-11.7},
      {0,4.9,3.9,15.6,-13.7,-2,-17.5,2,13.7,-15.6,-31.2,-11.7} };
    X x {}, win {}, b {};
    for (int i = 0; i < n; ++i) x[(size_t) i] = mov[(size_t) i].tuned ? mov[(size_t) i].lam : R;
    double E = run(x, win); const double stay = E;
    for (int r = 0; r < std::min(9, n + nf); ++r) {
      const auto& root = r < n ? mov[(size_t) r] : fix[(size_t) (r - n)]; const double base = root.tuned ? root.lam : R;
      for (int k = 0, tries = o.seven ? 4 : 3; k < tries; ++k) {
        const double* scale = k == tries - 1 ? fifths : roots[k];
        for (int i = 0; i < n; ++i) x[(size_t) i] = base + scale[((mov[(size_t) i].key - root.key) % 12 + 12) % 12];
        const double e = run(x, b); if (e < E - 1e-9 && e < stay - .02 * std::abs(stay)) { E = e; win = b; }
      }
    }
    for (int i = 0; i < n; ++i) { auto& y = v[(size_t) mov[(size_t) i].voice]; y.target = win[(size_t) i]; if (!y.tuned) { y.lam = y.target; y.tuned = true; } }
    double sw = 0, sx = 0; for (int i = 0; i < nv; ++i) { const double a = amp(v[(size_t) i], time); sw += a; sx += a * v[(size_t) i].target; }
    mean = sx / sw; hasMean = true;
  }
};

} // namespace hybrid
