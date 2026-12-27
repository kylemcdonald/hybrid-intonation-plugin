// Loads the installed MIDI effect as a host such as Logic does, plays C, E and G through it, and checks the MIDI it sends back.
#include <AudioToolbox/AudioToolbox.h>
#include <CoreMIDI/CoreMIDI.h>
#include <cmath>
#include <cstdio>
#include <map>
#include <vector>

struct Heard { std::map<int, double> cents; std::map<int, int> key; int events = 0; };

static OSStatus receive(void* user, const AudioTimeStamp*, UInt32, const MIDIPacketList* list) {
  auto& h = *static_cast<Heard*>(user); auto* p = &list->packet[0];
  for (UInt32 n = 0; n < list->numPackets; ++n, p = MIDIPacketNext(p)) for (int i = 0; i < p->length;) {
    const int kind = p->data[i] & 0xf0, ch = (p->data[i] & 15) + 1, size = kind == 0xc0 || kind == 0xd0 ? 2 : 3; if (i + size > p->length) break; ++h.events;
    if (kind == 0xe0) h.cents[ch] = (p->data[i + 1] + p->data[i + 2] * 128 - 8192) * 4800 / 8192.0;
    if (kind == 0x90 && p->data[i + 2]) h.key[ch] = p->data[i + 1]; else if (kind == 0x80 || kind == 0x90) h.key.erase(ch);
    i += size;
  }
  return noErr;
}
static int fail(const char* what, OSStatus s = 0) { std::printf("FAIL  %s (%d)\n", what, (int) s); return 1; }

int main() {
  const AudioComponentDescription want { 'aumi', 'Hymi', 'Kmcd', 0, 0 }; auto found = AudioComponentFindNext(nullptr, &want); if (!found) return fail("The Audio Unit is not installed");
  AudioUnit unit; if (auto s = AudioComponentInstanceNew(found, &unit)) return fail("open", s);
  Heard h; AUMIDIOutputCallbackStruct callback { receive, &h }; if (auto s = AudioUnitSetProperty(unit, kAudioUnitProperty_MIDIOutputCallback, kAudioUnitScope_Global, 0, &callback, sizeof callback)) return fail("MIDI output", s);
  if (auto s = AudioUnitInitialize(unit)) return fail("initialize", s);
  constexpr UInt32 frames = 512; std::vector<float> left(frames), right(frames); struct { AudioBufferList list; AudioBuffer second; } b; double now = 0;
  auto run = [&](int blocks) { for (int i = 0; i < blocks; ++i) {
    b.list.mNumberBuffers = 2; b.list.mBuffers[0] = { 1, frames * 4, left.data() }; b.list.mBuffers[1] = { 1, frames * 4, right.data() };
    AudioTimeStamp t {}; t.mSampleTime = now; t.mFlags = kAudioTimeStampSampleTimeValid; AudioUnitRenderActionFlags flags = 0; if (auto s = AudioUnitRender(unit, &flags, &t, 0, frames, &b.list)) return s; now += frames; } return OSStatus(noErr); };
  if (auto s = run(4)) return fail("render", s);
  for (UInt32 key : { 60u, 64u, 67u }) MusicDeviceMIDIEvent(unit, 0x90, key, 90, 0);
  if (auto s = run(200)) return fail("render", s);
  std::map<int, double> bend; for (auto [ch, key] : h.key) { bend[key] = h.cents[ch]; std::printf("      note %d on channel %d, %+.2f cents\n", key, ch, h.cents[ch]); }
  if (bend.size() != 3 || h.key.count(1) || std::abs(bend[64] - bend[60] + 13.69) > 1.2 || std::abs(bend[67] - bend[60] - 1.96) > 1.2) return fail("C, E and G should come back in tune on three channels");
  for (UInt32 key : { 60u, 64u, 67u }) MusicDeviceMIDIEvent(unit, 0x80, key, 0, 0);
  if (run(4) || !h.key.empty()) return fail("Notes should end");
  AudioUnitUninitialize(unit); AudioComponentInstanceDispose(unit); std::printf("ok    The Audio Unit sent back %d MIDI messages, in tune\n", h.events); return 0;
}
