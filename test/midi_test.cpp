// Plays notes through the MIDI effect, with no audio buffers as in an Audio Unit host, and checks the MIDI that comes out.
// Pass a folder to also save pictures of the window at several sizes.
#include "../src/Processor.h"
#include <iostream>
#include <map>
using M = juce::MidiMessage;
static int failures = 0;
static void check(bool ok, const juce::String& what) { std::cout << (ok ? "ok    " : "FAIL  ") << what << std::endl; failures += !ok; }

struct Rig {
  Processor p; static constexpr int block = 256; std::vector<M> midi; bool bypass = false;
  Rig() { p.setRateAndBufferSizeDetails(48000, block); p.prepareToPlay(48000, block); }
  void set(const char* id, float v) { auto* x = p.params.getParameter(id); x->setValueNotifyingHost(x->convertTo0to1(v)); }
  void run(double seconds, std::vector<M> events = {}) {
    juce::AudioBuffer<float> none(0, block); bool first = true;
    for (int left = (int) (seconds * 48000); left > 0; left -= block) {
      juce::MidiBuffer m; if (first) for (auto& e : events) m.addEvent(e, 3); first = false;
      if (bypass) p.processBlockBypassed(none, m); else p.processBlock(none, m); for (const auto e : m) midi.push_back(e.getMessage());
    }
  }
  struct Heard { double cents; int pressure, slide, channel; };
  std::map<int, Heard> sounding() const { // what an MPE synth would be playing
    std::map<int, Heard> state, out; std::map<int, int> key;
    for (auto& m : midi) { const int c = m.getChannel(); auto& s = state[c];
      if (m.isPitchWheel()) s.cents = (m.getPitchWheelValue() - 8192) * 4800 / 8192.0; else if (m.isChannelPressure()) s.pressure = m.getChannelPressureValue(); else if (m.isControllerOfType(74)) s.slide = m.getControllerValue();
      if (m.isNoteOn()) key[c] = m.getNoteNumber(); else if (m.isNoteOff() && key.count(c) && key[c] == m.getNoteNumber()) key.erase(c); }
    for (auto [c, k] : key) { out[k] = state[c]; out[k].channel = c; }
    return out;
  }
};
static M on(int k, int channel = 1) { return M::noteOn(channel, k, (juce::uint8) 90); }
static M off(int k, int channel = 1) { return M::noteOff(channel, k); }

int main(int argc, char** argv) {
  juce::ScopedJuceInitialiser_GUI gui; auto str = [](double v) { return juce::String(v, 2); };
  { Rig r; check(r.p.isMidiEffect() && r.p.getTotalNumOutputChannels() == 0 && r.p.getParameters().size() == 6, "A MIDI effect with no audio and six settings");
    r.run(1, { on(48), on(55), on(64) }); auto s = r.sounding();
    check(s.size() == 3 && std::abs(s[64].cents - s[48].cents + 13.69) < 1.2 && std::abs(s[55].cents - s[48].cents - 1.96) < 1.2, "C major is just: " + str(s[48].cents) + " " + str(s[55].cents) + " " + str(s[64].cents));
    check(s[48].channel > 1 && s[48].channel != s[55].channel && s[55].channel != s[64].channel, "Each note has its own channel");
    bool ready = false, early = true; std::map<int, bool> bent; for (auto& m : r.midi) { if (m.isControllerOfType(6) && m.getControllerValue() == 48) ready = true; if (m.isPitchWheel()) bent[m.getChannel()] = true; if (m.isNoteOn()) early &= ready && bent[m.getChannel()]; }
    check(early, "The MPE setup, then each note's bend, come before the note");
    r.run(.1, { off(48), off(55), off(64) }); check(r.sounding().empty(), "Notes end"); }
  { Rig r; r.set("wet", 0); r.run(1, { on(48), on(55), on(64) }); double w = 0; for (auto& [k, s] : r.sounding()) w = std::max(w, std::abs(s.cents)); check(w == 0, "0% wet is equal temperament"); }
  { Rig r; r.run(1, { on(48), on(64) }); r.bypass = true; r.run(1); auto s = r.sounding(); check(s.size() == 2 && s[64].cents == 0, "Bypass unbends held notes"); r.run(.1, { off(48), off(64) }); check(r.sounding().empty(), "and still ends them"); }
  { Rig r; r.run(.1, { M::controllerEvent(1, 64, 127), on(60), on(64) }); r.run(.5, { off(60), off(64) }); check(r.sounding().size() == 2, "Pedal keeps notes"); r.run(.1, { M::controllerEvent(1, 64, 0) }); check(r.sounding().empty(), "Pedal up ends them"); }
  { Rig a, b; a.run(1, { on(48, 2), on(64, 3) }); b.run(1, { on(48, 2), on(64, 3) });
    b.run(.2, { M::pitchWheel(3, 8192 + 1707), M::channelPressureChange(3, 77), M::controllerEvent(3, 74, 33) }); a.run(.2); auto x = a.sounding(), y = b.sounding();
    check(std::abs(y[64].cents - x[64].cents - 1000) < 2 && std::abs(y[48].cents - x[48].cents) < 1, "A slide on an MPE controller adds to its own note only: " + str(y[64].cents - x[64].cents));
    check(y[64].pressure == 77 && y[64].slide == 33 && y[48].pressure == 0, "Pressure and slide stay with their note");
    b.run(.1, { off(64, 3) }); b.run(.1, { on(65) }); check(b.sounding()[65].pressure == 0, "A later note starts without them"); }
  { Rig r; r.run(.1, { on(60), M::pitchWheel(1, 9000), M::controllerEvent(1, 1, 50) }); bool wheel = false, mod = false; for (auto& m : r.midi) { wheel |= m.getChannel() == 1 && m.isPitchWheel() && m.getPitchWheelValue() == 9000; mod |= m.getChannel() == 1 && m.isControllerOfType(1); } check(wheel && mod, "Pitch and mod wheels go to every note"); }
  { Rig r; std::vector<M> all, end; for (int i = 0; i < 40; ++i) { all.push_back(on(36 + i)); end.push_back(off(36 + i)); } r.run(1, all); check(r.sounding().size() <= 15, "At most 15 notes sound"); r.run(.2, end); check(r.sounding().empty(), "40 notes leave nothing stuck"); }
  { Rig r; r.run(.5, { on(60), on(64) }); const auto before = r.midi.size(); r.p.panic = true; r.run(.1); bool setup = false; for (auto i = before; i < r.midi.size(); ++i) setup |= r.midi[i].isControllerOfType(6); check(r.sounding().empty() && setup, "Reset ends notes and sends the MPE setup again"); }
  { Rig a, b; a.set("wet", 37); a.set("snap", .5f); juce::MemoryBlock m; a.p.getStateInformation(m); b.p.setStateInformation(m.getData(), (int) m.getSize()); check(std::abs(*b.p.params.getRawParameterValue("wet") - 37) < .1 && std::abs(*b.p.params.getRawParameterValue("snap") - .5) < .01, "Settings survive saving and loading"); }
  if (argc > 1) { Rig r; r.run(.5, { on(48), on(55), on(64), on(70), on(74) }); std::unique_ptr<juce::AudioProcessorEditor> e(r.p.createEditor());
    for (auto [w, h] : { std::pair { 640, 420 }, { 1024, 400 }, { 1180, 760 }, { 375, 560 }, { 375, 260 }, { 700, 240 } }) { e->setSize(w, h); auto image = e->createComponentSnapshot(e->getLocalBounds(), true, 1);
      juce::File f = juce::File::getCurrentWorkingDirectory().getChildFile(argv[1]).getChildFile(juce::String(w) + "x" + juce::String(h) + ".png"); f.deleteFile(); juce::FileOutputStream s(f); juce::PNGImageFormat().writeImageToStream(image, s); } }
  std::cout << (failures ? "FAILED" : "All passed") << std::endl; return failures != 0;
}
