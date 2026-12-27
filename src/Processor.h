#pragma once
#include <juce_audio_utils/juce_audio_utils.h>
#include "Tuner.h"

// The MIDI effect has no sound of its own: notes in, the same notes out with a pitch bend each. Otherwise this is an instrument.
constexpr bool midiOnly = JucePlugin_IsMidiEffect;

class Processor final : public juce::AudioProcessor, private juce::Timer {
public:
  Processor();
  ~Processor() override;
  void prepareToPlay(double, int) override;
  void releaseResources() override {}
  void reset() override { panic = true; }
  using juce::AudioProcessor::processBlock;
  void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
  void processBlockBypassed(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
  bool isBusesLayoutSupported(const BusesLayout&) const override;
  juce::AudioProcessorEditor* createEditor() override;
  bool hasEditor() const override { return true; }
  const juce::String getName() const override { return JucePlugin_Name; }
  bool acceptsMidi() const override { return true; }
  bool producesMidi() const override { return true; }
  bool isMidiEffect() const override { return midiOnly; }
  bool supportsMPE() const override { return midiOnly; }
  double getTailLengthSeconds() const override { return midiOnly ? 0 : 1; }
  int getNumPrograms() override { return 1; }
  int getCurrentProgram() override { return 0; }
  void setCurrentProgram(int) override {}
  const juce::String getProgramName(int) override { return {}; }
  void changeProgramName(int, const juce::String&) override {}
  void getStateInformation(juce::MemoryBlock&) override;
  void setStateInformation(const void*, int) override;

  juce::AudioProcessorValueTreeState params;
  // For the display: sounding key and the bend it gets, after Dry/Wet.
  struct Shown { std::atomic<int> key { -1 }; std::atomic<float> cents { 0 }; };
  std::array<Shown, hybrid::Tuner::maxVoices> shown;
  enum class Mts { off, on, missing, taken };
  std::atomic<Mts> mts { Mts::off };
  void updateMts(); // message thread only
  std::atomic<bool> panic { false }; // ends every note and forgets the pitch centre

private:
  struct Note { int id = -1, key = 0; float gain = 0, level = 0; double lam = 0, phase = 0, step = 0; int table = 0; bool held = false, pedal = false; };
  struct Member { int note = -1, key = 0, bend = 8192; juce::int64 freed = 0; }; // one MPE channel

  struct Input { double cents = 0; int pressure = 0, slide = -1; }; // expression arriving on one channel

  void timerCallback() override { updateMts(); }
  void handle(const juce::MidiMessage&, int at);
  void noteOn(int channel, int key, int velocity, int at);
  void noteOff(int id, int at);
  void allOff(int at);
  void control(int at);   // about once a millisecond: move the pitches, send them out
  void render(juce::AudioBuffer<float>&, int from, int to);
  void sendBends(int at);
  void express(const juce::MidiMessage&, int at);
  int wheelFor(const hybrid::Tuner::Voice&) const;
  void publishMts();
  double bendOf(const hybrid::Tuner::Voice& v) const { return wet * v.lam; }
  Member* memberFor(int id) { for (auto& m : members) if (m.note == id) return &m; return nullptr; }

  hybrid::Tuner tuner;
  std::array<Note, 48> notes;
  std::array<Member, 15> members;
  std::array<Input, 17> input; // by MIDI channel, 1 to 16
  juce::MidiBuffer out;
  std::atomic<float> *pWet, *pBend, *pReturn, *pSnap, *pSeven, *pFade, *pSound, *pVolume, *pMpe, *pMts;
  double rate = 44100, wet = 1, wheel = 0, lastSolve = 0;
  juce::int64 clock = 0;
  int stepLength = 44, untilControl = 0, controls = 0;
  float gain = 0;
  bool pedalDown = false, mpeOn = false, bypassed = false, mtsRegistered = false;
  juce::SpinLock mtsLock;
  JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(Processor)
};
