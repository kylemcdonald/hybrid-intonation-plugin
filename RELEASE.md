## Max for Live device: bends the notes going to your own synth

`Hybrid-Intonation.amxd` is a MIDI effect for Live 11 and Live 12 with Max for Live. Drag it onto a MIDI track before an MPE synth. Set the synth to MPE with a per-note bend range of 48 semitones. For a plugin synth, right-click its title bar in Live and choose Enable MPE Mode. Hold C, E and G and sweep Dry/Wet to check that the E moves.

This device is new and has only been tested outside Live. Please report problems with any red text from the Max Console.

## Instrument plugin with its own sound

VST3 for macOS 11 or later (Apple silicon and Intel) and 64-bit Windows, plus an Audio Unit for macOS.

**macOS:** unzip, then copy `Hybrid Intonation.vst3` to `/Library/Audio/Plug-Ins/VST3`. For the Audio Unit, copy `Hybrid Intonation.component` to `/Library/Audio/Plug-Ins/Components`. The plugin is not notarized, so macOS blocks it until you run this in Terminal:

    sudo xattr -dr com.apple.quarantine "/Library/Audio/Plug-Ins/VST3/Hybrid Intonation.vst3"

**Windows:** unzip, then copy `Hybrid Intonation.vst3` to `C:\Program Files\Common Files\VST3`.

Then rescan plugins in your DAW. It is an instrument, so put it on a MIDI track. Not yet tested in Ableton Live.
