#include "Processor.h"
#include "Editor.h"
#if ! JucePlugin_IsMidiEffect
#include "libMTSMaster.h"
#endif

namespace {
constexpr int tableSize = 2048, bands = 72;     // six bands an octave from 8 Hz
constexpr double solveEvery = .02;              // seconds, as in tunePerformance
constexpr int pedalCC = 64, bendRange = 48;     // semitones, the MPE default for member channels

// The organ and voice, as wavetables.
struct Tables {
  std::vector<float> data = std::vector<float>((size_t) (2 * bands * (tableSize + 1)));
  Tables() {
    for (int kind = 0; kind < 2; ++kind) for (int b = 0; b < bands; ++b) {
      const double hz = 8 * std::pow(2, b / 6.0), top = 8 * std::pow(2, (b + 1) / 6.0);
      const int n = juce::jlimit(1, kind ? 32 : 16, (int) (11000 / top)); double g[33] {}, e = 0;
      for (int k = 1; k <= n; ++k) {
        if (kind) { g[k] = .1; for (auto [c, w, a] : { std::array<double, 3> {430,110,1}, {820,140,.55}, {2500,300,.12}, {3300,400,.07} }) g[k] += a / (1 + std::pow((k * hz - c) / w, 2)); g[k] /= std::pow(k, .75); }
        else g[k] = std::pow(k, -1.15);
        e += g[k] * g[k];
      }
      auto* d = at(kind, b);
      for (int k = 1; k <= n; ++k) { const double a = g[k] / std::sqrt(e), w = juce::MathConstants<double>::twoPi * k / tableSize, p = k * k * .7;
        for (int i = 0; i <= tableSize; ++i) d[i] += (float) (a * std::cos(w * i - p)); }
    }
  }
  float* at(int kind, int band) { return data.data() + (kind * bands + band) * (tableSize + 1); }
};
Tables& tables() { static Tables t; return t; }

using Range = juce::NormalisableRange<float>;
Range skewed(float lo, float hi, float centre) { Range r(lo, hi); r.setSkewForCentre(centre); return r; }
constexpr float never = 60;

juce::AudioProcessorValueTreeState::ParameterLayout layout() {
  using F = juce::AudioParameterFloat; using B = juce::AudioParameterBool; using C = juce::AudioParameterChoice; using A = juce::AudioParameterFloatAttributes;
  auto seconds = [](float v, int) { return v >= never ? juce::String("Never") : v < 1 ? juce::String(juce::roundToInt(v * 1000)) + " ms" : juce::String(v, v < 10 ? 2 : 1) + " s"; };
  auto parse = [](const juce::String& s) { if (s.trim().startsWithIgnoreCase("n")) return never; return s.containsIgnoreCase("ms") ? s.getFloatValue() / 1000 : s.getFloatValue(); };
  auto time = A().withStringFromValueFunction(seconds).withValueFromStringFunction(parse);
  auto percent = A().withStringFromValueFunction([](float v, int) { return juce::String(juce::roundToInt(v)) + "%"; });
  auto decibels = A().withStringFromValueFunction([](float v, int) { return juce::String(v, 1) + " dB"; });
  auto id = [](const char* s) { return juce::ParameterID(s, 1); };
  juce::AudioProcessorValueTreeState::ParameterLayout l;
  l.add(std::make_unique<F>(id("wet"), "Dry/Wet", Range(0, 100), 100.f, percent),
        std::make_unique<F>(id("bend"), "Bend Time", skewed(0, 5, .3f), .15f, time),
        std::make_unique<F>(id("return"), "Return Time", skewed(.1f, never, 4), 4.f, time),
        std::make_unique<F>(id("snap"), "Chord Window", skewed(0, 1, .2f), .14f, time),
        std::make_unique<B>(id("seven"), "Barbershop Sevenths", false),
        std::make_unique<B>(id("fade"), "Notes Fade", false));
  if (!midiOnly)
  l.add(std::make_unique<C>(id("sound"), "Sound", juce::StringArray { "Off", "Organ", "Voice" }, 1),
        std::make_unique<F>(id("volume"), "Volume", Range(-48, 6), -9.f, decibels),
        std::make_unique<B>(id("mpe"), "MPE Out", true),
        std::make_unique<B>(id("mts"), "MTS-ESP", false));
  return l;
}
} // namespace

Processor::Processor() : AudioProcessor(midiOnly ? BusesProperties() : BusesProperties().withOutput("Output", juce::AudioChannelSet::stereo(), true)), params(*this, nullptr, "HybridIntonation", layout()) {
  static std::atomic<float> off { 0 }, always { 1 }; // the MIDI effect has no settings for these
  auto p = [this](const char* s) { return params.getRawParameterValue(s); };
  pWet = p("wet"); pBend = p("bend"); pReturn = p("return"); pSnap = p("snap"); pSeven = p("seven"); pFade = p("fade"); 
  if (midiOnly) { pSound = pVolume = pMts = &off; pMpe = &always; return; }
  pSound = p("sound"); pVolume = p("volume"); pMpe = p("mpe"); pMts = p("mts");
  tables(); startTimerHz(10);
}
Processor::~Processor() {
  stopTimer();
#if ! JucePlugin_IsMidiEffect
  if (mtsRegistered) MTS_DeregisterMaster();
#endif
}

bool Processor::isBusesLayoutSupported(const BusesLayout& l) const {
  if (midiOnly) return l.inputBuses.isEmpty() && l.outputBuses.isEmpty();
  const auto o = l.getMainOutputChannelSet(); return o == juce::AudioChannelSet::stereo() || o == juce::AudioChannelSet::mono();
}

void Processor::prepareToPlay(double sampleRate, int maxBlock) {
  rate = sampleRate; stepLength = juce::jmax(8, juce::roundToInt(rate * .001));
  tuner.reset(); notes.fill({}); members.fill({}); input.fill({}); clock = 0; lastSolve = 0; untilControl = controls = 0; wheel = 0; pedalDown = mpeOn = false;
  wet = *pWet / 100; gain = juce::Decibels::decibelsToGain(pVolume->load());
  out.ensureSize((size_t) juce::jmax(16384, maxBlock * 16));
}

// Registering loads a library, so it happens here on the message thread and not in processBlock.
void Processor::updateMts() {
#if ! JucePlugin_IsMidiEffect
  const bool want = *pMts > .5f;
  if (want && !mtsRegistered) {
    // The library isn't linked in. Without it the SDK's calls do nothing, and registering leaves "can register" unchanged.
    if (MTS_CanRegisterMaster()) { MTS_RegisterMaster(); const juce::SpinLock::ScopedLockType l(mtsLock); mtsRegistered = !MTS_CanRegisterMaster(); mts = mtsRegistered ? Mts::on : Mts::missing; if (mtsRegistered) MTS_SetScaleName("Hybrid Intonation"); }
    else mts = Mts::taken;
  } else if (!want) {
    const juce::SpinLock::ScopedLockType l(mtsLock); if (mtsRegistered) { MTS_DeregisterMaster(); mtsRegistered = false; } mts = Mts::off;
  }
#endif
}

void Processor::noteOn(int channel, int key, int velocity, int at) {
  const int id = channel * 128 + key; noteOff(id, at);
  // The tuner drops its oldest voice when full. Do it here first so the sound and the MIDI follow.
  if (tuner.size() == hybrid::Tuner::maxVoices) noteOff(tuner[0].id, at);
  tuner.noteOn(id, key, velocity, (double) clock / rate);
  const auto& v = tuner[tuner.size() - 1];

  auto* n = &notes[0]; for (auto& x : notes) { if (x.id < 0) { n = &x; break; } if (!x.held && (n->held || x.level < n->level)) n = &x; }
  *n = {}; n->id = id; n->key = key; n->lam = bendOf(v); n->held = true; n->gain = .13f * std::pow((float) velocity / 90, .7f);

  if (mpeOn) {
    Member* m = nullptr; for (auto& x : members) if (x.note < 0 && (!m || x.freed < m->freed)) m = &x;
    if (!m) { m = &members[0]; for (auto& x : members) if (x.freed < m->freed) m = &x; out.addEvent(juce::MidiMessage::noteOff((int) (m - members.data()) + 2, m->key), at); }
    const int ch = (int) (m - members.data()) + 2; m->note = id; m->key = key; m->freed = clock;
    m->bend = wheelFor(v);
    out.addEvent(juce::MidiMessage::pitchWheel(ch, m->bend), at);
    if (midiOnly) { // also clears pressure left on the channel by an earlier note
      const auto& in = input[(size_t) channel]; out.addEvent(juce::MidiMessage::channelPressureChange(ch, channel > 1 ? in.pressure : 0), at);
      if (channel > 1 && in.slide >= 0) out.addEvent(juce::MidiMessage::controllerEvent(ch, 74, in.slide), at);
    }
    out.addEvent(juce::MidiMessage::noteOn(ch, key, (juce::uint8) velocity), at);
  }
}

void Processor::noteOff(int id, int at) {
  tuner.noteOff(id, (double) clock / rate);
  for (auto& n : notes) if (n.id == id) n.held = n.pedal = false;
  if (auto* m = memberFor(id)) { out.addEvent(juce::MidiMessage::noteOff((int) (m - members.data()) + 2, m->key), at); m->note = -1; m->freed = clock; }
}

void Processor::allOff(int at) { for (auto& n : notes) if (n.id >= 0 && n.held) noteOff(n.id, at); while (tuner.size()) noteOff(tuner[0].id, at); pedalDown = false; }

void Processor::handle(const juce::MidiMessage& m, int at) {
  const int id = m.getChannel() * 128 + (m.isNoteOnOrOff() ? m.getNoteNumber() : 0);
  if (m.isNoteOn()) noteOn(m.getChannel(), m.getNoteNumber(), m.getVelocity(), at);
  else if (m.isNoteOff()) {
    if (!pedalDown) noteOff(id, at); else for (auto& n : notes) if (n.id == id && n.held) n.pedal = true;
  } else if (m.isControllerOfType(pedalCC)) { // resolved here, because a pedalled note still counts in the tuning
    pedalDown = m.getControllerValue() >= 64;
    if (!pedalDown) for (auto& n : notes) if (n.held && n.pedal) noteOff(n.id, at);
  } else if (m.isAllNotesOff() || m.isAllSoundOff()) allOff(at);
  else if (midiOnly) express(m, at);
  else {
    if (m.isPitchWheel()) wheel = (m.getPitchWheelValue() - 8192) / 8192.0 * 2;
    if (mpeOn && (m.isController() || m.isPitchWheel() || m.isChannelPressure())) { auto g = m; g.setChannel(1); out.addEvent(g, at); }
  }
}

// Channel 1 is the MPE master channel: what arrives there is for every note. Expression on another channel belongs to the
// notes that came in on it, and moves with them to the channels they go out on. The Max for Live device does the same.
void Processor::express(const juce::MidiMessage& m, int at) {
  using M = juce::MidiMessage; const int from = m.getChannel(); if (from < 1) return; auto& in = input[(size_t) from];
  auto toNotes = [&](auto make, int key = -1) { for (auto& x : members) if (x.note >= 0 && x.note / 128 == from && (key < 0 || x.key == key)) out.addEvent(make((int) (&x - members.data()) + 2), at); };
  if (m.isAftertouch()) return toNotes([&](int ch) { return M::channelPressureChange(ch, m.getAfterTouchValue()); }, m.getNoteNumber());
  if (m.isController()) switch (m.getControllerNumber()) { case 6: case 38: case 98: case 99: case 100: case 101: return; default: break; } // MPE setup, which this device sends itself
  if (from > 1) {
    if (m.isPitchWheel()) { in.cents = (m.getPitchWheelValue() - 8192) * bendRange * 100 / 8192.0; return sendBends(at); }
    if (m.isChannelPressure()) { in.pressure = m.getChannelPressureValue(); return toNotes([&](int ch) { return M::channelPressureChange(ch, in.pressure); }); }
    if (m.isControllerOfType(74)) { in.slide = m.getControllerValue(); return toNotes([&](int ch) { return M::controllerEvent(ch, 74, in.slide); }); }
  }
  if (m.isController() || m.isPitchWheel() || m.isChannelPressure() || m.isProgramChange()) { auto g = m; g.setChannel(1); out.addEvent(g, at); }
}

int Processor::wheelFor(const hybrid::Tuner::Voice& v) const {
  const int from = v.id / 128; const double cents = bendOf(v) + (midiOnly && from > 1 ? input[(size_t) from].cents : 0);
  return juce::jlimit(0, 16383, 8192 + juce::roundToInt(cents * 8192 / (bendRange * 100)));
}

void Processor::sendBends(int at) {
  for (int i = 0; i < tuner.size(); ++i) if (auto* m = memberFor(tuner[i].id)) {
    const int b = wheelFor(tuner[i]);
    if (b != m->bend) { m->bend = b; out.addEvent(juce::MidiMessage::pitchWheel((int) (m - members.data()) + 2, b), at); }
  }
}

void Processor::publishMts() {
#if ! JucePlugin_IsMidiEffect
  const juce::SpinLock::ScopedTryLockType l(mtsLock); if (!l.isLocked() || !mtsRegistered) return;
  double hz[128]; for (int k = 0; k < 128; ++k) hz[k] = 440 * std::exp2((k - 69 + wet * tuner.centre() / 100) / 12); // silent keys wait at the pitch centre
  for (int i = 0; i < tuner.size(); ++i) hz[tuner[i].key] = 440 * std::exp2((tuner[i].key - 69 + bendOf(tuner[i]) / 100) / 12);
  MTS_SetNoteTunings(hz);
#endif
}

void Processor::control(int at) {
  const double now = (double) clock / rate, goal = bypassed ? 0 : *pWet / 100;
  wet = tuner.size() == 0 || std::abs(goal - wet) < 1e-4 ? goal : wet + (goal - wet) * .05; // 20 ms, so turning the knob doesn't step
  if (now - lastSolve >= solveEvery) { tuner.tick(now); lastSolve = now; } else tuner.advance(now);
  for (int i = 0; i < tuner.size(); ++i) for (auto& n : notes) if (n.id == tuner[i].id && n.held) n.lam = bendOf(tuner[i]);
  if (++controls % 5 == 0) { if (mpeOn) sendBends(at); publishMts(); }
}

void Processor::render(juce::AudioBuffer<float>& audio, int from, int to) {
  const int count = to - from, kind = (int) *pSound - 1; if (count <= 0) return;
  const float target = kind < 0 ? 0 : juce::Decibels::decibelsToGain(pVolume->load()), smooth = 1 - (float) std::exp(-count / (.01 * rate)), g0 = gain, g1 = gain += (target - gain) * smooth;
  const float attack = 1 - (float) std::exp(-1 / (.03 * rate)), release = 1 - (float) std::exp(-1 / (.1 * rate));
  float* left = midiOnly ? nullptr : audio.getWritePointer(0);
  for (auto& n : notes) if (n.id >= 0) {
    const double hz = 440 * std::exp2((n.key - 69 + n.lam / 100 + wheel) / 12), step = hz / rate * tableSize; if (n.step == 0) n.step = step;
    const double slope = (step - n.step) / count; const float goal = n.held ? n.gain : 0, k = n.held ? attack : release;
    if (left && kind >= 0) {
      const float* t = tables().at(kind, juce::jlimit(0, bands - 1, (int) (6 * std::log2(hz / 8))));
      for (int i = 0; i < count; ++i) {
        const int p = (int) n.phase; const float f = (float) (n.phase - p);
        n.level += (goal - n.level) * k; left[from + i] += n.level * (t[p] + f * (t[p + 1] - t[p]));
        n.step += slope; n.phase += n.step; while (n.phase >= tableSize) n.phase -= tableSize;
      }
    } else n.level = goal;
    n.step = step; if (!n.held && n.level < 1e-5f) n.id = -1;
  }
  if (left) audio.applyGainRamp(0, from, count, g0, g1);
}

void Processor::processBlock(juce::AudioBuffer<float>& audio, juce::MidiBuffer& midi) {
  juce::ScopedNoDenormals quiet; audio.clear(); out.clear();
  if (!midiOnly && audio.getNumChannels() == 0) { midi.clear(); return; }
  tuner.o.glide = *pBend; tuner.o.home = *pReturn >= never ? std::numeric_limits<double>::infinity() : (double) *pReturn; tuner.o.snap = *pSnap; tuner.o.seven = *pSeven > .5f; tuner.o.decay = *pFade > .5f;
  if (panic.exchange(false)) { allOff(0); tuner.reset(); lastSolve = 0; if (midiOnly) mpeOn = false; } // the last part sends the MPE setup again, for a synth connected late
  if (const bool want = *pMpe > .5f; want != mpeOn) {
    if (want) out.addEvents(juce::MPEMessages::setLowerZone(15, bendRange, 2), 0, -1, 0);
    else for (auto& m : members) if (m.note >= 0) { out.addEvent(juce::MidiMessage::noteOff((int) (&m - members.data()) + 2, m.key), 0); m.note = -1; }
    mpeOn = want;
  }
  const int length = audio.getNumSamples(); int pos = 0;
  auto runTo = [&](int end) {
    while (pos < end) {
      if (untilControl == 0) { control(pos); untilControl = stepLength; }
      const int n = juce::jmin(end - pos, untilControl); render(audio, pos, pos + n); pos += n; clock += n; untilControl -= n;
    }
  };
  for (const auto e : midi) { runTo(juce::jlimit(0, length, e.samplePosition)); handle(e.getMessage(), juce::jmin(pos, juce::jmax(0, length - 1))); }
  runTo(length);
  for (int c = 1; c < audio.getNumChannels(); ++c) audio.copyFrom(c, 0, audio, 0, 0, length);
  for (int i = 0; i < (int) shown.size(); ++i) { const bool on = i < tuner.size(); if (on) shown[(size_t) i].cents = (float) bendOf(tuner[i]); shown[(size_t) i].key = on ? tuner[i].key : -1; }
  midi.swapWith(out);
}

// A bypassed MIDI effect keeps its channels and stops bending, so that notes held at the time still end.
void Processor::processBlockBypassed(juce::AudioBuffer<float>& audio, juce::MidiBuffer& midi) {
  if (!midiOnly) return AudioProcessor::processBlockBypassed(audio, midi);
  bypassed = true; processBlock(audio, midi); bypassed = false;
}

void Processor::getStateInformation(juce::MemoryBlock& b) { if (auto x = params.copyState().createXml()) copyXmlToBinary(*x, b); }
void Processor::setStateInformation(const void* d, int n) { if (auto x = getXmlFromBinary(d, n)) if (x->hasTagName(params.state.getType())) params.replaceState(juce::ValueTree::fromXml(*x)); }
juce::AudioProcessorEditor* Processor::createEditor() { return new Editor(*this); }
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new Processor(); }
