#pragma once

#include <VibeMeloEngine/HybridVoiceEngineSpec.hpp>

#include <aaudio/AAudio.h>
#include <atomic>
#include <memory>
#include <mutex>
#include <vector>

namespace margelo::nitro::app::vibemeloengine {

/**
 * One mono take: AAudio capture into a preallocated buffer, AAudio playback from it, and analysis with VibeMelo's
 * core (vm::analyzeAudio, vm::detectKey, vm::detectTempo) on Nitro's thread pool.
 *
 * Threads: JS calls the methods; AAudio calls the static callbacks on its own threads. The callbacks never lock or
 * allocate: the buffer is sized before a stream starts and only freed after the stream is closed, and everything they
 * share with the JS side is atomic. `_control` serialises the JS-side methods only.
 */
class HybridVoiceEngine final : public HybridVoiceEngineSpec {
public:
  HybridVoiceEngine();
  ~HybridVoiceEngine() override;

  bool getIsRecording() override;
  double getRecordedSeconds() override;
  double getMaxSeconds() override;
  double getInputLevel() override;
  bool getRecordingInterrupted() override;
  double getAnalysisProgress() override;
  bool getIsPlaying() override;
  double getPlaybackPosition() override;

  void startRecording() override;
  void stopRecording() override;
  void loadWav(const std::string& path) override;
  Promise<TakeAnalysis> analyze() override;
  void play(double fromSeconds) override;
  void stopPlayback() override;

private:
  static aaudio_data_callback_result_t inputCallback(AAudioStream* stream, void* user, void* data, int32_t frames);
  static aaudio_data_callback_result_t outputCallback(AAudioStream* stream, void* user, void* data, int32_t frames);
  static void inputErrorCallback(AAudioStream* stream, void* user, aaudio_result_t error);
  static void outputErrorCallback(AAudioStream* stream, void* user, aaudio_result_t error);

  void closeInputLocked();
  void closeOutputLocked();

  static constexpr double kMaxSeconds = 300.0;

  std::mutex _control;

  // ---- the take (written by the input callback while recording; read-only otherwise) ----
  std::vector<float> _take;          // sized to the capacity before recording starts
  std::atomic<int64_t> _frames{0};   // valid frames in _take
  int64_t _capacity = 0;             // frames _take can hold while recording
  double _sampleRate = 48000.0;

  // ---- capture ----
  AAudioStream* _input = nullptr;
  int32_t _inputChannels = 1;
  aaudio_format_t _inputFormat = AAUDIO_FORMAT_PCM_FLOAT;
  std::atomic<bool> _interrupted{false};
  std::atomic<float> _peak{0.0f};

  // ---- playback ----
  AAudioStream* _output = nullptr;
  int32_t _outputChannels = 1;
  aaudio_format_t _outputFormat = AAUDIO_FORMAT_PCM_FLOAT;
  double _playStep = 1.0;              // take frames per output frame
  int64_t _playFrames = 0;             // take length when playback started
  std::atomic<double> _playPos{0.0};   // in take frames
  std::atomic<bool> _playing{false};

  // ---- analysis ----
  std::shared_ptr<std::atomic<float>> _progress = std::make_shared<std::atomic<float>>(0.0f);
};

} // namespace margelo::nitro::app::vibemeloengine
