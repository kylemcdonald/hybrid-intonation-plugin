#include "Editor.h"

namespace { const juce::Colour bg(0xff16201d), panel(0xff1f2c28), ink(0xffeef3f1), mute(0xffa3b3ad), line(0xff3b4b46), still(0xff62b5e8); }

Editor::Look::Look() {
  setColour(juce::Label::textColourId, ink); setColour(juce::Slider::textBoxTextColourId, ink); setColour(juce::Slider::textBoxOutlineColourId, juce::Colours::transparentBlack);
  setColour(juce::ToggleButton::textColourId, ink); setColour(juce::ToggleButton::tickColourId, still); setColour(juce::ToggleButton::tickDisabledColourId, mute);
  setColour(juce::ComboBox::backgroundColourId, panel); setColour(juce::ComboBox::outlineColourId, line); setColour(juce::ComboBox::textColourId, ink); setColour(juce::ComboBox::arrowColourId, mute);
  setColour(juce::PopupMenu::backgroundColourId, panel); setColour(juce::PopupMenu::textColourId, ink); setColour(juce::PopupMenu::highlightedBackgroundColourId, line);
  setColour(juce::TextButton::buttonColourId, panel); setColour(juce::TextButton::textColourOffId, ink);
}
void Editor::Look::drawRotarySlider(juce::Graphics& g, int x, int y, int w, int h, float pos, float a0, float a1, juce::Slider&) {
  const auto r = juce::Rectangle<int>(x, y, w, h).toFloat().reduced(6); const float rad = juce::jmin(r.getWidth(), r.getHeight()) / 2, a = a0 + pos * (a1 - a0), t = juce::jmax(3.f, rad * .13f); const auto c = r.getCentre();
  auto arc = [&](float to, juce::Colour col) { juce::Path p; p.addCentredArc(c.x, c.y, rad - t / 2, rad - t / 2, 0, a0, to, true); g.setColour(col); g.strokePath(p, juce::PathStrokeType(t, juce::PathStrokeType::curved, juce::PathStrokeType::rounded)); };
  arc(a1, line); arc(a, still); g.setColour(ink); g.drawLine({ c.getPointOnCircumference(rad * .35f, a), c.getPointOnCircumference(rad * .68f, a) }, 2.5f);
}

void Editor::setUp(Knob& k, const char* id, const char* name, const char* tip) {
  k.slider.setSliderStyle(juce::Slider::RotaryHorizontalVerticalDrag); k.slider.setTextBoxStyle(juce::Slider::TextBoxBelow, false, 90, 22); k.slider.setTooltip(tip); k.slider.setColour(juce::Slider::textBoxOutlineColourId, juce::Colours::transparentBlack);
  k.name.setText(name, juce::dontSendNotification); k.name.setJustificationType(juce::Justification::centred);
  addAndMakeVisible(k.slider); addAndMakeVisible(k.name); k.link = std::make_unique<juce::AudioProcessorValueTreeState::SliderAttachment>(p.params, id, k.slider);
}
void Editor::setUp(Switch& s, const char* id, const char* name, const char* tip) {
  s.button.setButtonText(name); s.button.setTooltip(tip); addAndMakeVisible(s.button); s.link = std::make_unique<juce::AudioProcessorValueTreeState::ButtonAttachment>(p.params, id, s.button);
}

Editor::Editor(Processor& x) : AudioProcessorEditor(x), p(x) {
  setLookAndFeel(&look);
  setUp(wet, "wet", "Dry/Wet", "0% is equal temperament with no pitch bend. 100% is hybrid intonation.");
  setUp(bend, "bend", "Bend Time", "How long held notes take to move when new notes change the harmony.");
  setUp(back, "return", "Return Time", "How long the sounding notes take to drift back to concert pitch together. Turn it all the way up for never.");
  setUp(snap, "snap", "Chord Window", "Notes this new jump straight to a new pitch, so a loosely played chord settles at once. After that they follow Bend Time.");
  setUp(seven, "seven", "Barbershop sevenths", "Allow ratios with 7, such as 7:4.");
  setUp(fade, "fade", "Notes fade", "Turn on for piano, plucks and other sounds that die away. Old notes then count for less.");
  if (!midiOnly) {
    setUp(volume, "volume", "Volume", "Level of the built-in sound.");
    setUp(mpe, "mpe", "MPE out", "Send each note on its own MIDI channel with its pitch bend, range 48 semitones.");
    setUp(mts, "mts", "MTS-ESP", "Retune every MTS-ESP synth in the session. Needs the free MTS-ESP library.");
    sound.addItemList({ "Sound off", "Organ", "Voice" }, 1); sound.setTooltip("Built-in sound. Turn it off when this plugin drives another synth."); addAndMakeVisible(sound);
    soundLink = std::make_unique<juce::AudioProcessorValueTreeState::ComboBoxAttachment>(p.params, "sound", sound);
  }
  recentre.onClick = [this] { p.panic = true; }; recentre.setTooltip("End every note and go back to A440."); addAndMakeVisible(recentre);
  status.setColour(juce::Label::textColourId, mute); addAndMakeVisible(status);
  if (midiOnly) { // Audio Unit hosts on iPad choose the size. Their keyboard would cover the window, so the values can't be typed.
    setResizable(true, false); setResizeLimits(280, 220, 4000, 4000);
   #if JUCE_IOS
    for (auto* k : { &wet, &bend, &back, &snap }) k->slider.setTextBoxIsEditable(false);
   #endif
  }
  setSize(640, midiOnly ? 420 : 470); startTimerHz(30);
}
Editor::~Editor() { stopTimer(); setLookAndFeel(nullptr); }

void Editor::timerCallback() {
  const char* s = ""; switch (p.mts.load()) { case Processor::Mts::on: s = "MTS-ESP is on"; break; case Processor::Mts::missing: s = "MTS-ESP library not installed"; break;
    case Processor::Mts::taken: s = "Another MTS-ESP master is active"; break; case Processor::Mts::off: break; }
  status.setText(s, juce::dontSendNotification); repaint(meter);
}

static void place(juce::Label& name, juce::Slider& slider, juce::Rectangle<int> b) { name.setBounds(b.removeFromTop(22)); slider.setBounds(b); }

void Editor::layOutMidiOnly() {
  auto r = getLocalBounds().reduced(16, 10); showTitle = getHeight() >= 320 || getWidth() < 560; // a short, wide window has no room for it
  auto foot = r.removeFromBottom(40); auto head = showTitle ? r.removeFromTop(36) : foot; recentre.setBounds(head.removeFromRight(110).reduced(0, 2)); if (showTitle) r.removeFromTop(8); const int gap = juce::jmin(24, foot.getWidth() / 20);
  seven.button.setBounds(foot.removeFromLeft(juce::jmin(200, foot.getWidth() * 3 / 5))); foot.removeFromLeft(gap); fade.button.setBounds(foot.removeFromLeft(130));
  Knob* knobs[] { &wet, &bend, &back, &snap }; const int columns = r.getWidth() < 440 && r.getHeight() > 280 ? 2 : 4, rows = 4 / columns;
  const int high = juce::jlimit(90, 230, r.getHeight() * (rows == 2 ? 32 : 52) / 100); auto dials = r.removeFromBottom(high * rows); r.removeFromBottom(8); meter = r;
  for (int i = 0; i < 4; ++i) place(knobs[i]->name, knobs[i]->slider, { dials.getX() + dials.getWidth() * (i % columns) / columns, dials.getY() + high * (i / columns), dials.getWidth() / columns, high });
}

void Editor::resized() {
  if (midiOnly) return layOutMidiOnly();
  auto r = getLocalBounds().reduced(16); r.removeFromTop(34); meter = r.removeFromTop(130); r.removeFromTop(10);
  auto place = [](Knob& k, juce::Rectangle<int> b) { ::place(k.name, k.slider, b); };
  auto top = r.removeFromTop(150); const int w = top.getWidth() / 3; place(wet, top.removeFromLeft(w)); place(bend, top.removeFromLeft(w)); place(back, top);
  r.removeFromTop(8); place(snap, r.removeFromLeft(110)); place(volume, r.removeFromLeft(110)); r.removeFromLeft(14);
  auto a = r.removeFromLeft(r.getWidth() / 2); auto row = [](juce::Rectangle<int>& b) { return b.removeFromTop(30).reduced(0, 2); };
  seven.button.setBounds(row(a)); fade.button.setBounds(row(a)); sound.setBounds(row(a).withTrimmedRight(16));
  mpe.button.setBounds(row(r)); mts.button.setBounds(row(r)); recentre.setBounds(row(r)); 
  status.setBounds(getWidth() - 296, 14, 280, 26); status.setJustificationType(juce::Justification::centredRight);
}

void Editor::paint(juce::Graphics& g) {
  g.fillAll(bg); g.setColour(ink); g.setFont(juce::FontOptions(20.f, juce::Font::bold)); if (showTitle) g.drawText("Hybrid Intonation", 16, 12, 300, 28, juce::Justification::centredLeft);
  const auto m = meter.toFloat(); g.setColour(panel); g.fillRoundedRectangle(m, 6);
  const float mid = m.getCentreY(), unit = juce::jmax(.3f, (m.getHeight() / 2 - 22) / 30); g.setColour(line); g.drawHorizontalLine((int) mid, m.getX() + 8, m.getRight() - 8); g.setFont(juce::FontOptions(14.f));
  struct Bar { int key; float cents; }; std::vector<Bar> bars; for (auto& s : p.shown) if (const int k = s.key; k >= 0) bars.push_back({ k, s.cents });
  if (bars.empty()) { g.setColour(mute); auto below = meter.withTrimmedTop(meter.getHeight() / 2 + 4).reduced(8, 0); below.setHeight(juce::jmin(below.getHeight(), 70));
    if (midiOnly && p.wrapperType == juce::AudioProcessor::wrapperType_Standalone) g.drawFittedText("To use this, open an app that hosts Audio Units, such as AUM, and add Hybrid Intonation as a MIDI effect before an MPE synth.", below, juce::Justification::centred, 3);
    else g.drawFittedText("Play a chord to see how far each note bends", below, juce::Justification::centred, 2);
    return; }
  std::sort(bars.begin(), bars.end(), [](auto a, auto b) { return a.key < b.key; });
  const float w = juce::jmin(midiOnly ? 72.f : 56.f, (m.getWidth() - 16) / (float) bars.size()); float x = m.getCentreX() - w * (float) bars.size() / 2;
  for (auto [key, cents] : bars) {
    const float h = juce::jlimit(-30.f, 30.f, cents) * unit; const bool up = cents >= 0;
    g.setColour(still); g.fillRoundedRectangle(x + w * .3f, up ? mid - h : mid, w * .4f, juce::jmax(2.f, std::abs(h)), 2);
    if (w > 28) {
      const float top = up ? mid - h - 19 : mid - h + 1; g.setColour(ink); g.drawText((up ? "+" : juce::String::fromUTF8("\xe2\x88\x92")) + juce::String(juce::roundToInt(std::abs(cents))), juce::Rectangle<float>(x, top, w, 18), juce::Justification::centred);
      g.setColour(mute); g.drawText(juce::MidiMessage::getMidiNoteName(key, true, true, 3), juce::Rectangle<float>(x, up ? mid + 3 : mid - 20, w, 18), juce::Justification::centred);
    }
    x += w;
  }
}
