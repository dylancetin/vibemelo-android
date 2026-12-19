# Included by the NitroUI runtime build after the VibeMeloEngine target is created.
# Links VibeMelo's plain C++20 analysis core (git submodule at <repo>/vibemelo, Source/Core only, no JUCE) and AAudio.

get_filename_component(VM_MODULE_DIR "${CMAKE_CURRENT_LIST_DIR}/.." REALPATH)
get_filename_component(VM_REPO_DIR "${VM_MODULE_DIR}/../.." REALPATH)
set(VM_SOURCE_DIR "${VM_REPO_DIR}/vibemelo/Source")
if(NOT EXISTS "${VM_SOURCE_DIR}/Core/Analysis/Analysis.h")
  message(FATAL_ERROR "VibeMelo core not found at ${VM_SOURCE_DIR}. Run: git submodule update --init")
endif()

file(GLOB_RECURSE VM_CORE_SOURCES CONFIGURE_DEPENDS "${VM_SOURCE_DIR}/Core/*.cpp")
add_library(vm_core STATIC ${VM_CORE_SOURCES})
target_include_directories(vm_core PUBLIC "${VM_SOURCE_DIR}")
target_compile_features(vm_core PUBLIC cxx_std_20)
# The analysis is the slow part of the app: optimise it in Debug builds too (Debug otherwise builds with -O0).
target_compile_options(vm_core PRIVATE -O2 -fno-finite-math-only)
set_target_properties(vm_core PROPERTIES POSITION_INDEPENDENT_CODE ON)

target_include_directories(VibeMeloEngine PRIVATE "${VM_MODULE_DIR}/cpp/include")
target_compile_options(VibeMeloEngine PRIVATE -O2 -Wall -Wextra)
target_link_libraries(VibeMeloEngine vm_core aaudio log)
