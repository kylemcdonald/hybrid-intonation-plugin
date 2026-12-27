**Changed in 1.2.1:** the Dry/Wet control is now called **Amount** in the plugin, the Logic MIDI effect, the Max for Live device and the browser version. It does the same thing. The browser version now starts with the sine sound and has Attack and Release controls.

**[Try it in your browser](https://kylemcdonald.github.io/hybrid-intonation-plugin/)** first. Nothing to install.

## MIDI effect for Logic

`Hybrid-Intonation-MIDI-for-Logic.zip` is an Audio Unit MIDI effect for macOS 11 or later (Apple silicon and Intel). It has no sound of its own. It bends the notes going to your own synth.

1. Unzip, then copy `Hybrid Intonation MIDI.component` to `/Library/Audio/Plug-Ins/Components`.
2. The plugin is not notarized, so macOS blocks it until you run this in Terminal:

       sudo xattr -dr com.apple.quarantine "/Library/Audio/Plug-Ins/Components/Hybrid Intonation MIDI.component"

3. Restart Logic. On a software instrument track, choose it in the MIDI FX slot, under Audio Units, Kyle McDonald.
4. Turn on MPE in the instrument with a bend range of 48 semitones. In Logic's own instruments, set MIDI Mono Mode to On (Common Base Channel 1) and Mono Mode Pitch Range to 48.
5. Hold C, E and G and sweep Amount. The E should move by about 10 cents.

It passes Apple's Audio Unit validation and a test that checks the MIDI it sends. It has not been tried in Logic itself yet, so please report what happens.

## Max for Live device: bends the notes going to your own synth

`Hybrid-Intonation.amxd` is a MIDI effect for Live 11 and Live 12 with Max for Live. Drag it onto a MIDI track before an MPE synth. Set the synth to MPE with a per-note bend range of 48 semitones. For a plugin synth, right-click its title bar in Live and choose Enable MPE Mode. Hold C, E and G and sweep Amount to check that the E moves.

This device is new and has only been tested outside Live. Please report problems with any red text from the Max Console.

## Instrument plugin with its own sound

VST3 for macOS 11 or later (Apple silicon and Intel) and 64-bit Windows, plus an Audio Unit for macOS.

**macOS:** unzip, then copy `Hybrid Intonation.vst3` to `/Library/Audio/Plug-Ins/VST3`. For the Audio Unit, copy `Hybrid Intonation.component` to `/Library/Audio/Plug-Ins/Components`. The plugin is not notarized, so macOS blocks it until you run this in Terminal:

    sudo xattr -dr com.apple.quarantine "/Library/Audio/Plug-Ins/VST3/Hybrid Intonation.vst3"

**Windows:** unzip, then copy `Hybrid Intonation.vst3` to `C:\Program Files\Common Files\VST3`.

Then rescan plugins in your DAW. It is an instrument, so put it on a MIDI track. Not yet tested in Ableton Live.
