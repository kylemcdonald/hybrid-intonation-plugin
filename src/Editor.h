#pragma once
#include "Processor.h"

class Editor final : public juce::AudioProcessorEditor, private juce::Timer {
public:
  explicit Editor(Processor&);
  ~Editor() override;
  void paint(juce::Graphics&) override;
  void resized() override;
private:
  struct Look : juce::LookAndFeel_V4 {
    Look();
    void drawRotarySlider(juce::Graphics&, int, int, int, int, float, float, float, juce::Slider&) override;
  };
  struct Knob { juce::Slider slider; juce::Label name; std::unique_ptr<juce::AudioProcessorValueTreeState::SliderAttachment> link; };
  struct Switch { juce::ToggleButton button; std::unique_ptr<juce::AudioProcessorValueTreeState::ButtonAttachment> link; };
  void timerCallback() override;
  void setUp(Knob&, const char* id, const char* name, const char* tip);
  void setUp(Switch&, const char* id, const char* name, const char* tip);

  Processor& p; Look look;
  Knob wet, bend, back, snap, volume; Switch seven, fade, mpe, mts;
  juce::ComboBox sound; std::unique_ptr<juce::AudioProcessorValueTreeState::ComboBoxAttachment> soundLink;
  juce::TextButton recentre { "Reset pitch" }; juce::Label status;
  void layOutMidiOnly();
  juce::Rectangle<int> meter; bool showTitle = true;
  juce::TooltipWindow tips { this, 500 };
};
