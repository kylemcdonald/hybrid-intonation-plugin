// Plays notes through the whole processor and measures what comes out. Pass a path to also save a picture of the window.
#include "../src/Processor.h"
#include "libMTSClient.h"
#include <chrono>
#include <complex>
#include <iostream>
#include <map>
using M = juce::MidiMessage;
static int failures = 0;
static void check(bool ok, const juce::String& what) { std::cout << (ok ? "ok    " : "FAIL  ") << what << std::endl; failures += !ok; }

struct Rig {
  Processor p; double rate; int block; juce::int64 now = 0; std::vector<float> audio; std::vector<std::pair<double, M>> midi; double worst = 0;
  Rig(double r = 48000, int b = 256) : rate(r), block(b) { p.setPlayConfigDetails(0, 2, r, b); p.prepareToPlay(r, b); }
  void set(const char* id, float v) { auto* x = p.params.getParameter(id); x->setValueNotifyingHost(x->convertTo0to1(v)); }
  void run(double seconds, std::vector<M> events = {}) {
    juce::AudioBuffer<float> a(2, block); bool first = true;
    for (int left = (int) (seconds * rate); left > 0; left -= block) {
      juce::MidiBuffer m; if (first) for (auto& e : events) m.addEvent(e, 3); first = false;
      const auto s = std::chrono::steady_clock::now(); p.processBlock(a, m); worst = std::max(worst, std::chrono::duration<double>(std::chrono::steady_clock::now() - s).count());
      audio.insert(audio.end(), a.getReadPointer(0), a.getReadPointer(0) + block); for (const auto e : m) midi.push_back({ (double) (now + e.samplePosition) / rate, e.getMessage() }); now += block;
    }
  }
  double now_(int key) const { for (auto& s : p.shown) if (s.key == key) return s.cents; return 1e9; } // the bend the window shows
  // Exact pitch of one fundamental: phase advance between two windowed measurements 0.1 s apart, in cents from equal temperament.
  double cents(int key, double at) const {
    const double f = 440 * std::exp2((key - 69) / 12.0); const int n = (int) (.3 * rate), hop = (int) (.1 * rate), start = (int) (at * rate);
    auto phase = [&](int from) { std::complex<double> z; for (int i = 0; i < n; ++i) z += (double) audio[(size_t) (from + i)] * (.5 - .5 * std::cos(juce::MathConstants<double>::twoPi * i / n)) * std::polar(1.0, -juce::MathConstants<double>::twoPi * f * (from + i) / rate); return std::arg(z); };
    const double d = std::remainder(phase(start + hop) - phase(start), juce::MathConstants<double>::twoPi); return 1200 * std::log2(1 + d / juce::MathConstants<double>::twoPi / .1 / f);
  }
  std::map<int, double> bends(double until = 1e9) const { // key -> cents a receiving synth would play
    std::map<int, int> wheel, key; std::map<int, double> out;
    for (auto& [t, m] : midi) if (t <= until) { const int c = m.getChannel(); if (m.isPitchWheel() && c > 1) wheel[c] = m.getPitchWheelValue(); if (m.isNoteOn()) key[c] = m.getNoteNumber(); if (m.isNoteOff()) key.erase(c); }
    for (auto [c, k] : key) out[k] = (wheel.count(c) ? wheel[c] - 8192 : 0) * 4800.0 / 8192;
    return out;
  }
};
static M on(int k, int v = 90) { return M::noteOn(1, k, (juce::uint8) v); }
static M off(int k) { return M::noteOff(1, k); }

int main(int argc, char** argv) {
  juce::ScopedJuceInitialiser_GUI gui; auto str = [](double v) { return juce::String(v, 2); };
  { Rig r; r.run(2, { on(48), on(55), on(64) }); const double c = r.cents(48, 1.5), g = r.cents(55, 1.5), e = r.cents(64, 1.5); auto b = r.bends();
    check(std::abs(e - c + 13.69) < 1 && std::abs(g - c - 1.96) < 1, "C major sounds just: third " + str(e - c) + ", fifth " + str(g - c));
    check(std::abs(b[48] - c) < .8 && std::abs(b[55] - g) < .8 && std::abs(b[64] - e) < .8, "MPE bends match the sound: " + str(b[48]) + " " + str(b[55]) + " " + str(b[64])); }
  { Rig r; r.set("wet", 0); r.run(2, { on(48), on(55), on(64) }); auto b = r.bends(); double w = 0; for (int k : { 48, 55, 64 }) w = std::max({ w, std::abs(r.cents(k, 1.5)), std::abs(b[k]) });
    check(w < .05, "0% wet is equal temperament, largest error " + str(w)); bool any = false; for (auto& [t, m] : r.midi) any |= m.isPitchWheel() && m.getPitchWheelValue() != 8192; check(!any, "0% wet sends no bends"); }
  { Rig a, b; b.set("wet", 50); for (auto* r : { &a, &b }) r->run(2, { on(48), on(55), on(64) }); check(std::abs(a.cents(64, 1.5) / 2 - b.cents(64, 1.5)) < .1, "50% wet halves the bend: " + str(a.cents(64, 1.5)) + " and " + str(b.cents(64, 1.5))); }
  { // A held E while C major becomes A major. The 0 ms run shows where it is going.
    double at[3], before = 0; int i = 0; for (float t : { 0.f, .1f, 1.f }) { Rig r; r.set("bend", t); r.set("snap", 0); r.set("return", 60); r.run(2, { on(60), on(64), on(67) }); before = r.now_(64); r.run(.3, { off(60), off(67), on(57), on(61) }); at[i++] = r.now_(64); }
    auto left = [&](int k) { return (at[k] - at[0]) / (before - at[0]); };
    check(std::abs(before - at[0]) > 5, "Held E is asked to move from " + str(before) + " to " + str(at[0]));
    // The solver also resists change a little, as it does in engine.js, so a bend takes somewhat longer than its label.
    const double fast = -.3 / std::log(left(1)), slow = -.3 / std::log(left(2));
    check(fast > .1 && fast < .16 && slow > 1 && slow < 1.6, "Bend Time 0.1 s and 1 s really take " + str(fast) + " and " + str(slow) + " s"); }
  for (float t : { .5f, 3.f }) { // Hold the third alone until the tuner has forgotten the chord, so only the return moves it.
    Rig r; r.set("return", 60); r.run(2, { on(60), on(64), on(67) }); r.run(20, { off(60), off(67) }); const double x = r.now_(64); r.set("return", t); r.run(t); const double y = r.now_(64);
    check(std::abs(y / x - std::exp(-1)) < .01, "Return Time " + str(t) + " s leaves " + str(y / x * 100) + "% of " + str(x) + " cents after that time (36.8 expected)"); }
  { Rig r; r.set("return", 60); r.run(2, { on(60), on(64), on(67) }); r.run(1, { off(60), off(67) }); const double x = r.now_(64); r.run(20); check(std::abs(r.now_(64) - x) < 1.5 && std::abs(x) > 5, "Never stays put: " + str(x) + ", 20 s later " + str(r.now_(64))); }
  { Rig r; r.run(.1, { M::controllerEvent(1, 64, 127), on(60), on(64) }); r.run(.5, { off(60), off(64) }); check(r.bends().size() == 2, "Pedal keeps notes sounding"); r.run(.5, { M::controllerEvent(1, 64, 0) }); check(r.bends().empty(), "Pedal up ends them");
    r.run(2); check(juce::FloatVectorOperations::findMaximum(r.audio.data() + r.audio.size() - 4800, 4800) < 1e-4f, "Silence afterwards"); }
  for (double sr : { 44100.0, 96000.0 }) for (int bs : { 32, 1024 }) { Rig r(sr, bs); r.run(1.2, { on(48), on(55), on(64) }); check(std::abs(r.cents(64, .7) - r.cents(48, .7) + 13.69) < 1, "Same third at " + str(sr) + " Hz, block " + juce::String(bs)); }
  { Rig r(48000, 64); std::vector<M> all; for (int i = 0; i < 40; ++i) all.push_back(on(36 + i * 2 % 60 + i / 30, 60 + i)); r.run(2, all); r.run(1, { M::allNotesOff(1) }); bool ok = true; for (float s : r.audio) ok &= std::isfinite(s);
    check(ok && r.bends().empty(), "40 notes at once, then all off, leaves nothing stuck"); std::cout << "      slowest 64-sample block " << str(r.worst * 1000) << " ms of 1.33" << std::endl;
for (int n : { 8, 16 }) { std::vector<M> chord; for (int i = 0; i < n; ++i) chord.push_back(on(36 + i * 3)); Rig q(48000, 64); q.run(3, chord); std::cout << "      slowest block, " << n << " notes struck together " << str(q.worst * 1000) << " ms of 1.33" << std::endl; } }
  { Rig a, b; a.set("wet", 37); a.set("return", 60); a.set("sound", 2); juce::MemoryBlock m; a.p.getStateInformation(m); b.p.setStateInformation(m.getData(), (int) m.getSize());
    check(std::abs(*b.p.params.getRawParameterValue("wet") - 37) < .1 && *b.p.params.getRawParameterValue("return") >= 60 && *b.p.params.getRawParameterValue("sound") == 2, "Settings survive saving and loading");
    check(a.p.params.getParameter("return")->getCurrentValueAsText() == "Never", "Return Time reads Never at the top"); }
  { Rig r; r.set("mts", 1); r.p.updateMts();
    if (r.p.mts == Processor::Mts::missing) std::cout << "skip  MTS-ESP, its library is not installed" << std::endl;
    else { auto* c = MTS_RegisterClient(); r.run(1, { on(48), on(55), on(64) }); const double hz = MTS_NoteToFrequency(c, 64, -1), want = 440 * std::exp2((64 - 69 + r.now_(64) / 100) / 12);
      check(r.p.mts == Processor::Mts::on && MTS_HasMaster(c) && std::abs(1200 * std::log2(hz / want)) < .1 && std::abs(r.now_(64)) > 5, "An MTS-ESP client gets " + str(hz) + " Hz for E4, bent " + str(r.now_(64)) + " cents");
      r.set("mts", 0); r.p.updateMts(); check(!MTS_HasMaster(c), "Turning MTS-ESP off lets go"); MTS_DeregisterClient(c); } }
  if (argc > 1) { Rig r; r.run(.5, { on(48), on(55), on(64), on(70), on(74) }); std::unique_ptr<juce::AudioProcessorEditor> e(r.p.createEditor()); auto image = e->createComponentSnapshot(e->getLocalBounds(), true, 2); juce::File f(argv[1]); f.deleteFile(); juce::FileOutputStream s(f); juce::PNGImageFormat().writeImageToStream(image, s); }
  std::cout << (failures ? "FAILED" : "All passed") << std::endl; return failures != 0;
}
