#include <VibeMeloEngine/WavFile.hpp>

#include <algorithm>
#include <cstdint>
#include <cstring>
#include <fstream>
#include <stdexcept>

namespace margelo::nitro::app::vibemeloengine {
namespace {

uint32_t u32(const unsigned char* p) { return uint32_t(p[0]) | uint32_t(p[1]) << 8 | uint32_t(p[2]) << 16 | uint32_t(p[3]) << 24; }
uint16_t u16(const unsigned char* p) { return uint16_t(p[0] | p[1] << 8); }

float sampleAt(const unsigned char* p, int bits, bool isFloat) {
  if (isFloat) {
    if (bits == 32) {
      float f;
      std::memcpy(&f, p, 4);
      return f;
    }
    double d;
    std::memcpy(&d, p, 8);
    return float(d);
  }
  switch (bits) {
    case 8: return (float(p[0]) - 128.0f) / 128.0f;
    case 16: return float(int16_t(u16(p))) / 32768.0f;
    case 24: {
      int32_t v = int32_t(uint32_t(p[0]) << 8 | uint32_t(p[1]) << 16 | uint32_t(p[2]) << 24) >> 8;
      return float(v) / 8388608.0f;
    }
    default: return float(int32_t(u32(p))) / 2147483648.0f;
  }
}

} // namespace

MonoAudio readWavMono(const std::string& path, double maxSeconds) {
  std::ifstream file(path, std::ios::binary);
  if (!file) throw std::runtime_error("Can't open " + path);

  unsigned char header[12];
  if (!file.read(reinterpret_cast<char*>(header), 12) || std::memcmp(header, "RIFF", 4) != 0 || std::memcmp(header + 8, "WAVE", 4) != 0)
    throw std::runtime_error("Not a WAV file: " + path);

  int channels = 0, bits = 0;
  bool isFloat = false;
  double rate = 0.0;
  bool haveFormat = false;

  for (;;) {
    unsigned char chunk[8];
    if (!file.read(reinterpret_cast<char*>(chunk), 8)) throw std::runtime_error("WAV file has no audio data");
    const uint32_t size = u32(chunk + 4);
    if (std::memcmp(chunk, "fmt ", 4) == 0) {
      std::vector<unsigned char> fmt(size);
      if (size < 16 || !file.read(reinterpret_cast<char*>(fmt.data()), size)) throw std::runtime_error("Broken WAV format chunk");
      uint16_t tag = u16(fmt.data());
      channels = u16(fmt.data() + 2);
      rate = double(u32(fmt.data() + 4));
      bits = u16(fmt.data() + 14);
      if (tag == 0xFFFE && size >= 26) tag = u16(fmt.data() + 24); // sub-format GUID starts with the format tag
      if (tag == 3) isFloat = true;
      else if (tag != 1) throw std::runtime_error("Unsupported WAV encoding (only PCM and float)");
      if (channels < 1 || rate < 8000.0 || rate > 384000.0) throw std::runtime_error("Unsupported WAV layout");
      if (isFloat ? (bits != 32 && bits != 64) : (bits != 8 && bits != 16 && bits != 24 && bits != 32))
        throw std::runtime_error("Unsupported WAV bit depth");
      haveFormat = true;
      if (size & 1) file.ignore(1);
    } else if (std::memcmp(chunk, "data", 4) == 0) {
      if (!haveFormat) throw std::runtime_error("WAV data before format");
      const int bytesPerFrame = channels * bits / 8;
      int64_t frames = int64_t(size) / bytesPerFrame;
      const int64_t maxFrames = int64_t(maxSeconds * rate);
      if (frames > maxFrames) frames = maxFrames;

      MonoAudio out;
      out.sampleRate = rate;
      out.samples.resize(size_t(frames));
      std::vector<unsigned char> block(size_t(bytesPerFrame) * 4096);
      int64_t done = 0;
      while (done < frames) {
        const int64_t n = std::min<int64_t>(4096, frames - done);
        file.read(reinterpret_cast<char*>(block.data()), std::streamsize(n * bytesPerFrame));
        const int64_t got = int64_t(file.gcount()) / bytesPerFrame;
        for (int64_t f = 0; f < got; ++f) {
          float sum = 0.0f;
          const unsigned char* p = block.data() + f * bytesPerFrame;
          for (int c = 0; c < channels; ++c) sum += sampleAt(p + c * (bits / 8), bits, isFloat);
          out.samples[size_t(done + f)] = sum / float(channels);
        }
        done += got;
        if (got < n) break;
      }
      out.samples.resize(size_t(done));
      if (out.samples.empty()) throw std::runtime_error("WAV file is empty");
      return out;
    } else {
      file.ignore(std::streamsize(size + (size & 1)));
    }
  }
}

} // namespace margelo::nitro::app::vibemeloengine
