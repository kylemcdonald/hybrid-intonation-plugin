VST3 for macOS 11 or later (Apple silicon and Intel) and 64-bit Windows, plus an Audio Unit for macOS.

**macOS:** unzip, then copy `Hybrid Intonation.vst3` to `/Library/Audio/Plug-Ins/VST3`. For the Audio Unit, copy `Hybrid Intonation.component` to `/Library/Audio/Plug-Ins/Components`. The plugin is not notarized, so macOS blocks it until you run this in Terminal:

    sudo xattr -dr com.apple.quarantine "/Library/Audio/Plug-Ins/VST3/Hybrid Intonation.vst3"

**Windows:** unzip, then copy `Hybrid Intonation.vst3` to `C:\Program Files\Common Files\VST3`.

Then rescan plugins in your DAW. It is an instrument, so put it on a MIDI track. Not yet tested in Ableton Live.
