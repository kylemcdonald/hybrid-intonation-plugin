# Hybrid Intonation plugin

An instrument plugin (VST3, and AU on macOS) that tunes itself while you play. Each note moves toward simple frequency ratios with the notes around it, and the whole chord drifts back to concert pitch. It has a simple organ and voice, and it can retune other synths.

![The plugin window, showing how many cents each note of a chord is bent](window.png)

**Using Ableton Live with your own synth?** Get the [Max for Live device](m4l/README.md) instead. It goes right before any MPE synth and bends the notes on their way in.

**On an iPad?** There is a [MIDI effect for iPad and iPhone](ios/README.md) that works like the Max for Live device. It has no download yet, so you have to build it.

**[Download for macOS and Windows](https://github.com/kylemcdonald/hybrid-intonation-plugin/releases/latest)**. The release page has the install steps. Put it on a MIDI track and play.

| Control | What it does |
| --- | --- |
| **Dry/Wet** | Scales every bend. 0% is equal temperament with no pitch bend, 100% is hybrid intonation. |
| **Bend Time** | How long held notes take to move when new notes change the harmony. New notes start in tune. The tuner resists change a little, so a bend takes roughly 1.4 times the label. |
| **Return Time** | How long the bend takes to shrink to 37% of its size. All sounding notes return together, so intervals stay pure and it is the chord's average that reaches zero. All the way up is Never. |
| **Chord Window** | Notes younger than this jump to a new pitch, whatever Bend Time says, so a loosely played chord settles at once. |
| **Barbershop sevenths** | Allows ratios with 7, such as 7:4. |
| **Notes fade** | For piano and plucks. Older notes count for less. |
| **Sound**, **Volume** | The built-in sound. Turn it off when driving another synth. |
| **MPE out** | Each note on its own MIDI channel with its pitch bend. Range 48 semitones, the MPE default. |
| **MTS-ESP** | Retunes every MTS-ESP synth in the session. Needs the free [MTS-ESP library](https://github.com/ODDSound/MTS-ESP/tree/main/libMTS). |
| **Reset pitch** | Ends every note and goes back to A440. |

## Playing your own synths

- **MTS-ESP** needs no MIDI routing between tracks. Send the same notes to this plugin and to the synth. The synth has to follow tuning changes during a note, and not all of them do.
- **In Ableton Live**, the [Max for Live device](m4l/README.md) is the simplest way. It needs no routing.
- **MPE out** needs a host that records or routes a plugin's MIDI output with its channels and pitch bends intact. This has not been tested in Ableton Live. Turn on MPE for the receiving synth.

## Build

    cmake -S . -B build -DCMAKE_BUILD_TYPE=Release
    cmake --build build --config Release --parallel
    ctest --test-dir build -C Release --output-on-failure

macOS needs Xcode, Windows needs Visual Studio with C++, and Linux needs the packages in JUCE's `docs/Linux Dependencies.md`. CMake downloads JUCE and MTS-ESP. Pushing a `v*` tag builds, tests and releases the macOS and Windows versions.

`src/Tuner.h` is the tuner. It has no dependencies. `test/parity.cpp` prints its pitches for a list of notes, to compare with the original JavaScript version.

## Licence

[AGPLv3](LICENSE), because it uses [JUCE](https://juce.com) under that licence. Retuning other synths uses ODDSound's [MTS-ESP](https://github.com/ODDSound/MTS-ESP).
