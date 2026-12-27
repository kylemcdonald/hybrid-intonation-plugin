# Hybrid Intonation for iPad and iPhone

An Audio Unit v3 MIDI effect that tunes chords as you play. It has no sound. It passes your notes through and gives each its own pitch bend, so any MPE synth after it plays in hybrid intonation. Needs iOS or iPadOS 15.

## Use

1. Install the app and open it once, so that hosts can find the Audio Unit.
2. In a host that takes Audio Unit MIDI effects, such as AUM, add Hybrid Intonation and send your keyboard to it.
3. Send its MIDI output to an MPE synth, on all channels. Turn MPE on in the synth, with a per-note bend range of 48 semitones. Don't also send the keyboard straight to the synth.
4. Hold C, E and G and sweep Dry/Wet. The E should move by about 10 cents.

The window shows how many cents each note is bent. The controls match the [plugin](../README.md). Return Time all the way up means never. Up to 15 notes sound at once. Expression from an MPE controller stays with its note. If the synth was connected late and bends by the wrong amount, press Reset pitch, which sends the MPE setup again.

## Build

Needs a Mac with Xcode and an Apple developer team.

    cmake -S . -B build-ios -G Xcode -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_XCODE_ATTRIBUTE_DEVELOPMENT_TEAM=<team id> -DCMAKE_XCODE_ATTRIBUTE_CODE_SIGN_STYLE=Automatic

Open the project in `build-ios`, choose the scheme `HybridIntonationMidi_Standalone` and your iPad, and run.

`test/midi_test.cpp` checks the MIDI on a desktop computer. The scheme `auv3_host` is an app for the simulator that loads the installed Audio Unit in its own process, plays a chord and logs PASS or FAIL.

It has been tested with that app in the iPad simulator, and not yet on an iPad or in AUM.
