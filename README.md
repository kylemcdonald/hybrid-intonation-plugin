# Hybrid Intonation plugin

The anchored gliding mode as an instrument plugin. Put it on a MIDI track and play. It has a simple organ and voice, and it can retune other synths.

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
- **MPE out** needs a host that records or routes a plugin's MIDI output with its channels and pitch bends intact. This has not been tested in Ableton Live. Turn on MPE for the receiving synth.

## Return Time and the website

On the website the pull toward A440 is spread over several settings and gets slower with the glide. The plugin uses the engine's `home` option instead, which gives an exact time. At the defaults the pitches stay within about 1 to 2 cents RMS of the website's gliding mode on the eight ordinary performances, and 4 on the two endless ones.

## Build

    cmake -S plugin -B data/plugin/build -DCMAKE_BUILD_TYPE=Release
    cmake --build data/plugin/build --config Release --parallel
    ctest --test-dir data/plugin/build -C Release --output-on-failure
    node tools/plugin_parity.mjs     # compares src/Tuner.h with web/js/engine.js on every performance

macOS needs Xcode, Windows needs Visual Studio with C++, and Linux needs the packages in JUCE's `docs/Linux Dependencies.md`. CMake downloads JUCE and MTS-ESP. The GitHub workflow `plugin.yml` builds, tests and packages the macOS and Windows versions.

Install by copying `Hybrid Intonation.vst3` to `/Library/Audio/Plug-Ins/VST3` (macOS) or `C:\Program Files\Common Files\VST3` (Windows). A downloaded macOS build is not notarized, so clear its quarantine flag first: `xattr -dr com.apple.quarantine "Hybrid Intonation.vst3"`.

JUCE is used under the AGPLv3. Anyone you give the plugin to must be able to get its source, unless you have a JUCE licence.
