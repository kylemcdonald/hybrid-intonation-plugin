cmake_minimum_required(VERSION 3.22)
if(CMAKE_SYSTEM_NAME STREQUAL "iOS")
  set(CMAKE_OSX_DEPLOYMENT_TARGET "15.0" CACHE STRING "")
  set(CMAKE_OSX_ARCHITECTURES "arm64" CACHE STRING "")
else()
  set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "")
  set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "")
endif()
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>") # no Visual C++ runtime to install
project(HybridIntonation VERSION 1.3.0 LANGUAGES C CXX)
if(APPLE)
  enable_language(OBJC OBJCXX)
endif()
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)
FetchContent_Declare(juce GIT_REPOSITORY https://github.com/juce-framework/JUCE.git GIT_TAG 9.0.7 GIT_SHALLOW ON)
FetchContent_Declare(mts GIT_REPOSITORY https://github.com/ODDSound/MTS-ESP.git GIT_TAG f214739b8832e7f297cb9970d0c0efbf783f1462)
set(BUILD_NUMBER 1 CACHE STRING "Each upload to App Store Connect needs a higher one")
set(MIDI_NAME "Hybrid Intonation MIDI")
if(CMAKE_SYSTEM_NAME STREQUAL "iOS")
  set(MIDI_NAME "Hybrid Intonation")
  set(MIDI_FORMATS AUv3 Standalone)
elseif(APPLE)
  set(MIDI_FORMATS AU)
endif()
FetchContent_MakeAvailable(juce mts) # MTS-ESP has no CMakeLists.txt, so this only downloads it

# The MIDI effect: an Audio Unit for Logic on macOS. For iPad and iPhone it is an Audio Unit v3 inside a small app, which only
# CMake's Xcode generator can build. Elsewhere this is just the code, for the test.
juce_add_plugin(HybridIntonationMidi
  PRODUCT_NAME "${MIDI_NAME}" COMPANY_NAME "Kyle McDonald" BUNDLE_ID net.kylemcdonald.hybridintonation.midi BUILD_VERSION "${BUILD_NUMBER}"
  PLUGIN_MANUFACTURER_CODE Kmcd PLUGIN_CODE Hymi FORMATS ${MIDI_FORMATS} AU_EXPORT_PREFIX HybridIntonationMidiAU
  DESCRIPTION "Tunes chords as you play, with a pitch bend for each note"
  IS_SYNTH FALSE IS_MIDI_EFFECT TRUE NEEDS_MIDI_INPUT TRUE NEEDS_MIDI_OUTPUT TRUE ICON_BIG "${CMAKE_CURRENT_SOURCE_DIR}/ios/icon.png"
  IPAD_SCREEN_ORIENTATIONS UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight
  IPHONE_SCREEN_ORIENTATIONS UIInterfaceOrientationPortrait UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight
  PLIST_TO_MERGE "<plist><dict><key>ITSAppUsesNonExemptEncryption</key><false/></dict></plist>")
target_sources(HybridIntonationMidi PRIVATE src/Processor.cpp src/Editor.cpp)
target_include_directories(HybridIntonationMidi PUBLIC src)
target_compile_definitions(HybridIntonationMidi PUBLIC JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0)
target_link_libraries(HybridIntonationMidi PRIVATE juce::juce_audio_utils
  PUBLIC juce::juce_recommended_config_flags juce::juce_recommended_warning_flags juce::juce_recommended_lto_flags)

if(CMAKE_SYSTEM_NAME STREQUAL "iOS")
  # An app that loads the finished Audio Unit the way a host does, plays a chord through it and shows its window.
  add_executable(auv3_host test/auv3_host.mm)
  set_target_properties(auv3_host PROPERTIES MACOSX_BUNDLE TRUE MACOSX_BUNDLE_GUI_IDENTIFIER net.kylemcdonald.auv3host
    XCODE_ATTRIBUTE_PRODUCT_BUNDLE_IDENTIFIER net.kylemcdonald.auv3host XCODE_ATTRIBUTE_TARGETED_DEVICE_FAMILY "1,2" XCODE_ATTRIBUTE_CLANG_ENABLE_OBJC_ARC YES
    MACOSX_BUNDLE_INFO_PLIST "${CMAKE_CURRENT_SOURCE_DIR}/test/auv3_host.plist")
  target_link_libraries(auv3_host PRIVATE "-framework UIKit" "-framework AVFoundation" "-framework AudioToolbox" "-framework CoreAudioKit")
  return()
endif()

juce_add_plugin(HybridIntonation
  PRODUCT_NAME "Hybrid Intonation" COMPANY_NAME "Kyle McDonald" BUNDLE_ID net.kylemcdonald.hybridintonation
  PLUGIN_MANUFACTURER_CODE Kmcd PLUGIN_CODE Hybi FORMATS VST3 AU
  IS_SYNTH TRUE NEEDS_MIDI_INPUT TRUE NEEDS_MIDI_OUTPUT TRUE VST3_CATEGORIES Instrument Synth COPY_PLUGIN_AFTER_BUILD FALSE)
target_sources(HybridIntonation PRIVATE src/Processor.cpp src/Editor.cpp ${mts_SOURCE_DIR}/Master/libMTSMaster.cpp)
target_include_directories(HybridIntonation PUBLIC src PRIVATE ${mts_SOURCE_DIR}/Master)
target_compile_definitions(HybridIntonation PUBLIC JUCE_WEB_BROWSER=0 JUCE_USE_CURL=0 JUCE_VST3_CAN_REPLACE_VST2=0 JUCE_DISPLAY_SPLASH_SCREEN=0)
target_link_libraries(HybridIntonation PRIVATE juce::juce_audio_utils ${CMAKE_DL_LIBS}
  PUBLIC juce::juce_recommended_config_flags juce::juce_recommended_warning_flags juce::juce_recommended_lto_flags)

# Plays notes through the finished processor and measures the sound and the MIDI that come out.
add_executable(plugin_test test/plugin_test.cpp ${mts_SOURCE_DIR}/Client/libMTSClient.cpp)
target_link_libraries(plugin_test PRIVATE HybridIntonation)
target_include_directories(plugin_test PRIVATE ${mts_SOURCE_DIR}/Client $<TARGET_PROPERTY:HybridIntonation,INCLUDE_DIRECTORIES>)
target_compile_definitions(plugin_test PRIVATE $<TARGET_PROPERTY:HybridIntonation,COMPILE_DEFINITIONS>)
enable_testing()
add_test(NAME plugin COMMAND plugin_test)

add_executable(midi_test test/midi_test.cpp)
target_link_libraries(midi_test PRIVATE HybridIntonationMidi)
target_include_directories(midi_test PRIVATE $<TARGET_PROPERTY:HybridIntonationMidi,INCLUDE_DIRECTORIES>)
target_compile_definitions(midi_test PRIVATE $<TARGET_PROPERTY:HybridIntonationMidi,COMPILE_DEFINITIONS>)
add_test(NAME midi COMMAND midi_test)

if(APPLE)
  # Loads the installed Audio Unit the way a host does and checks the MIDI it sends back. Run it after copying the component into place.
  add_executable(au_host test/au_host.cpp)
  target_link_libraries(au_host PRIVATE "-framework AudioToolbox" "-framework CoreMIDI" "-framework CoreFoundation")
endif()
