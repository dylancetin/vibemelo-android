#pragma once

#include <string>
#include <vector>

namespace margelo::nitro::app::vibemeloengine {

struct MonoAudio {
  double sampleRate = 0.0;
  std::vector<float> samples;
};

/** Reads a RIFF/WAVE file (PCM 8/16/24/32 bit, float 32/64, also WAVE_FORMAT_EXTENSIBLE), mixed down to mono.
    Throws std::runtime_error with a readable message. */
MonoAudio readWavMono(const std::string& path, double maxSeconds);

} // namespace margelo::nitro::app::vibemeloengine
