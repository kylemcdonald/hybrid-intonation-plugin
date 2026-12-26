# Hybrid Intonation for Max for Live

A MIDI effect that tunes chords as you play. It passes your notes through and gives each its own pitch bend, so any MPE synth after it on the track plays in hybrid intonation. Works in Live 11 (Max 8) and Live 12 (Max 9), with Max for Live.

## Use

1. Drag `Hybrid Intonation.amxd` onto a MIDI track, before the synth.
2. The synth must play MPE with a per-note bend range of 48 semitones. For a plugin synth, right-click its title bar in Live and choose Enable MPE Mode, and turn MPE on in the synth too if it has a switch.
3. Hold C, E and G and sweep Dry/Wet. The E should move by about 10 cents.

The controls match the [plugin](../README.md). Return Time all the way up means never. Up to 15 notes sound at once. The sustain pedal is handled in the device, because pedalled notes still count in the tuning. Expression from an MPE controller stays with its note.

## How it works

Max runs JavaScript at low priority, so notes go through native objects and never wait for it. They start with a bend looked up in a list of twelve pitch classes that the engine keeps current. The engine then steers the bends while notes sound.

`tuner.js` is the engine rewritten in the 2011 JavaScript that Max 8 runs. It gives the same pitches as the original JavaScript engine.

    node m4l/build.mjs     # writes the .amxd from tuner.js and device.js
    node m4l/test.mjs      # plays MIDI through the .amxd in a small imitation of Max

The test also compares `tuner.js` with the original engine when it runs inside the project this folder comes from. The test follows the Max reference pages. It does not replace trying the device in Live.
