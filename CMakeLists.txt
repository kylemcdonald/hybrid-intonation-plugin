cmake_minimum_required(VERSION 3.22)
set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "")
set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "")
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>") # no Visual C++ runtime to install
project(HybridIntonation VERSION 1.0.0 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)
FetchContent_Declare(juce GIT_REPOSITORY https://github.com/juce-framework/JUCE.git GIT_TAG 9.0.7 GIT_SHALLOW ON)
FetchContent_Declare(mts GIT_REPOSITORY https://github.com/ODDSound/MTS-ESP.git GIT_TAG f214739b8832e7f297cb9970d0c0efbf783f1462)
FetchContent_MakeAvailable(juce mts) # MTS-ESP has no CMakeLists.txt, so this only downloads it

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
