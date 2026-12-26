// Reads "glide home snap seven decay" then "on off key vel" lines; prints every sounding pitch at each 20 ms tick, then the slowest solve.
#include "../src/Tuner.h"
#include <chrono>
#include <cstdio>
#include <cstdlib>
int main() {
  hybrid::Tuner T; char home[32]; int seven, decay;
  if (std::scanf("%lf %31s %lf %d %d", &T.o.glide, home, &T.o.snap, &seven, &decay) != 5) return 1;
  T.o.home = std::strtod(home, nullptr); T.o.seven = seven; T.o.decay = decay;
  struct Ev { double t; int on, i, key, vel; }; std::vector<Ev> ev; double a, b; int k, v, i = 0;
  while (std::scanf("%lf %lf %d %d", &a, &b, &k, &v) == 4) { ev.push_back({a, 1, i, k, v}); ev.push_back({b, 0, i++, k, v}); }
  std::stable_sort(ev.begin(), ev.end(), [](const Ev& x, const Ev& y) { return x.t != y.t ? x.t < y.t : x.on < y.on; });
  size_t e = 0; double worst = 0; const double end = ev.back().t;
  auto timed = [&](auto f) { auto s = std::chrono::steady_clock::now(); f(); worst = std::max(worst, std::chrono::duration<double, std::micro>(std::chrono::steady_clock::now() - s).count()); };
  for (double t = 0; t <= end + 1.0 / 50; t += 1.0 / 50) {
    for (; e < ev.size() && ev[e].t <= t; ++e) timed([&] { if (ev[e].on) T.noteOn(ev[e].i, ev[e].key, ev[e].vel, ev[e].t); else T.noteOff(ev[e].i, ev[e].t); });
    timed([&] { T.tick(t); });
    for (int j = 0; j < T.size(); ++j) std::printf("%d:%.9f ", T[j].id, T[j].lam);
    std::printf("\n");
  }
  std::printf("worst %.1f\n", worst);
}
