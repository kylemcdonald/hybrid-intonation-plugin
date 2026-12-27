// Loads the installed Audio Unit in its own process, as a host on iPad does. Plays C, E and G through it, prints the MIDI that
// comes back, and leaves its window open with the chord held. The last line printed is PASS or FAIL.
#import <AVFoundation/AVFoundation.h>
#import <CoreAudioKit/CoreAudioKit.h>
#import <UIKit/UIKit.h>
#include <atomic>
#include <map>
#include <mutex>
#include <vector>

struct Sent { AUEventSampleTime at; std::vector<uint8_t> bytes; };
static std::vector<Sent> sent; static std::mutex sentLock;

@interface Host : UIResponder <UIApplicationDelegate>
@property (nonatomic, strong) UIWindow* window;
@end

@implementation Host { AUAudioUnit* unit; AURenderBlock render; AUScheduleMIDIEventBlock schedule; double now; NSTimer* timer; UIViewController* shown; }

- (BOOL)application:(UIApplication*)app didFinishLaunchingWithOptions:(NSDictionary*)options {
  self.window = [[UIWindow alloc] initWithFrame:UIScreen.mainScreen.bounds]; self.window.rootViewController = [UIViewController new]; self.window.rootViewController.view.backgroundColor = UIColor.darkGrayColor; [self.window makeKeyAndVisible];
  const AudioComponentDescription want { kAudioUnitType_MIDIProcessor, 'Hymi', 'Kmcd', 0, 0 };
  for (AVAudioUnitComponent* c in [AVAudioUnitComponentManager.sharedAudioUnitComponentManager componentsMatchingDescription:want]) NSLog(@"HOST found %@ by %@, version %@", c.name, c.manufacturerName, c.versionString);
  [AUAudioUnit instantiateWithComponentDescription:want options:kAudioComponentInstantiation_LoadOutOfProcess completionHandler:^(AUAudioUnit* au, NSError* error) {
    dispatch_async(dispatch_get_main_queue(), ^{ if (au) [self start:au]; else [self finish:NO why:error.description]; });
  }];
  return YES;
}

- (void)finish:(BOOL)ok why:(NSString*)why { NSLog(@"HOST %@", why); NSLog(@"HOST %@", ok ? @"PASS" : @"FAIL"); }

- (void)start:(AUAudioUnit*)au {
  unit = au; NSLog(@"HOST MIDI outputs %@, MPE %d, settings: %@", au.MIDIOutputNames, au.supportsMPE, [[au.parameterTree.allParameters valueForKey:@"displayName"] componentsJoinedByString:@", "]);
  au.maximumFramesToRender = 512;
  au.MIDIOutputEventBlock = ^OSStatus(AUEventSampleTime at, uint8_t cable, NSInteger length, const uint8_t* bytes) { std::lock_guard<std::mutex> l(sentLock); sent.push_back({ at, { bytes, bytes + length } }); return noErr; };
  NSError* error = nil; if (![au allocateRenderResourcesAndReturnError:&error]) return [self finish:NO why:error.description];
  render = au.renderBlock; schedule = au.scheduleMIDIEventBlock;
  [self run:10]; for (uint8_t key : { 60, 64, 67 }) { const uint8_t on[] { 0x90, key, 90 }; schedule(AUEventSampleTimeImmediate, 0, 3, on); }
  if (![self run:200]) return;
  [self judge];
  [au requestViewControllerWithCompletionHandler:^(AUViewControllerBase* view) { dispatch_async(dispatch_get_main_queue(), ^{ [self show:view]; }); }];
  timer = [NSTimer scheduledTimerWithTimeInterval:.01 repeats:YES block:^(NSTimer*) { [self run:1]; }];
}

- (BOOL)run:(int)blocks {
  static float data[2][512]; AudioBufferList* list = (AudioBufferList*) calloc(1, sizeof(AudioBufferList) + sizeof(AudioBuffer)); const NSUInteger channels = unit.outputBusses.count ? MIN(2u, unit.outputBusses[0].format.channelCount) : 1; OSStatus status = noErr;
  for (int i = 0; i < blocks && status == noErr; ++i) {
    list->mNumberBuffers = (UInt32) channels; for (NSUInteger c = 0; c < channels; ++c) list->mBuffers[c] = { 1, sizeof data[c], data[c] };
    AudioTimeStamp t {}; t.mSampleTime = now; t.mFlags = kAudioTimeStampSampleTimeValid; AudioUnitRenderActionFlags flags = 0; status = render(&flags, &t, 512, 0, list, nil); now += 512;
  }
  free(list); if (status != noErr) { [timer invalidate]; [self finish:NO why:[NSString stringWithFormat:@"render error %d", (int) status]]; } return status == noErr;
}

- (void)judge {
  std::lock_guard<std::mutex> l(sentLock); std::map<int, double> cents; std::map<int, int> key;
  for (auto& s : sent) for (size_t i = 0; i + 2 < s.bytes.size(); i += 3) { const int kind = s.bytes[i] & 0xf0, ch = s.bytes[i] & 15, a = s.bytes[i + 1], b = s.bytes[i + 2];
    if (kind == 0xd0) { i -= 1; continue; } if (kind == 0xe0) cents[ch] = (a + b * 128 - 8192) * 4800 / 8192.0; if (kind == 0x90 && b) key[ch] = a; }
  std::map<int, double> bend; for (auto [ch, k] : key) { bend[k] = cents[ch]; NSLog(@"HOST note %d on channel %d, %+.2f cents", k, ch + 1, cents[ch]); }
  [self finish:bend.size() == 3 && key.size() == 3 && !key.count(0) && fabs(bend[64] - bend[60] + 13.69) < 1.2 && fabs(bend[67] - bend[60] - 1.96) < 1.2 why:[NSString stringWithFormat:@"%zu MIDI events came back", sent.size()]];
}

- (void)show:(UIViewController*)view {
  if (!view) return [self finish:NO why:@"no window"]; shown = view; UIViewController* root = self.window.rootViewController; NSLog(@"HOST window prefers %@", NSStringFromCGSize(view.preferredContentSize));
  [root addChildViewController:view]; const CGRect all = root.view.bounds; view.view.frame = CGRectMake(20, 60, all.size.width - 40, MIN(460, all.size.height - 120)); [root.view addSubview:view.view]; [view didMoveToParentViewController:root];
}
@end

int main(int argc, char** argv) { @autoreleasepool { return UIApplicationMain(argc, argv, nil, NSStringFromClass(Host.class)); } }
