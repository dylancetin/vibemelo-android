#include <VibeMeloEngine/HybridVoiceEngine.hpp>
#include <VibeMeloEngine/WavFile.hpp>

#include "Core/Analysis/Analysis.h"
#include "Core/Edit/MusicMath.h"
#include "Core/Model/Types.h"

#include <android/log.h>
#include <algorithm>
#include <cctype>
#include <cmath>
#include <stdexcept>
#include <string>

#define VM_LOG(...) __android_log_print(ANDROID_LOG_INFO, "VibeMelo", __VA_ARGS__)

namespace margelo::nitro::app::vibemeloengine {
namespace {

std::string resultText(aaudio_result_t result) {
  const char* text = AAudio_convertResultToText(result);
  return text != nullptr ? text : std::to_string(result);
}

/** Waits (bounded) until a stream that was asked to stop or pause reaches that state, so closing it can't race a
    callback that is still running. */
void stopAndClose(AAudioStream* stream) {
  if (stream == nullptr) return;
  AAudioStream_requestStop(stream);
  aaudio_stream_state_t state = AAudioStream_getState(stream);
  for (int i = 0; i < 20 && state != AAUDIO_STREAM_STATE_STOPPED && state != AAUDIO_STREAM_STATE_DISCONNECTED &&
                  state != AAUDIO_STREAM_STATE_CLOSED;
       ++i) {
    aaudio_stream_state_t next = AAUDIO_STREAM_STATE_UNINITIALIZED;
    if (AAudioStream_waitForStateChange(stream, state, &next, 50'000'000) != AAUDIO_OK) break;
    state = next;
  }
  AAudioStream_close(stream);
}

void storeMax(std::atomic<float>& target, float value) {
  float old = target.load(std::memory_order_relaxed);
  while (value > old && !target.compare_exchange_weak(old, value, std::memory_order_relaxed)) {
  }
}

std::string keyText(const vm::Scale& scale) {
  std::string name = scale.name;
  for (auto& c : name) c = char(std::tolower(static_cast<unsigned char>(c)));
  return vm::edit::pitchClassName(scale.tonic, scale) + " " + name;
}

} // namespace

HybridVoiceEngine::HybridVoiceEngine() = default;

HybridVoiceEngine::~HybridVoiceEngine() {
  std::lock_guard lock(_control);
  closeInputLocked();
  closeOutputLocked();
}

// ---- state ------------------------------------------------------------------------------------------------------

bool HybridVoiceEngine::getIsRecording() {
  std::lock_guard lock(_control);
  return _input != nullptr && !_interrupted.load();
}

double HybridVoiceEngine::getRecordedSeconds() {
  return _sampleRate > 0.0 ? double(_frames.load(std::memory_order_acquire)) / _sampleRate : 0.0;
}

double HybridVoiceEngine::getMaxSeconds() { return kMaxSeconds; }

double HybridVoiceEngine::getInputLevel() { return double(_peak.exchange(0.0f, std::memory_order_relaxed)); }

bool HybridVoiceEngine::getRecordingInterrupted() { return _interrupted.load(); }

double HybridVoiceEngine::getAnalysisProgress() { return double(_progress->load()); }

bool HybridVoiceEngine::getIsPlaying() { return _playing.load(); }

double HybridVoiceEngine::getPlaybackPosition() {
  return _sampleRate > 0.0 ? _playPos.load(std::memory_order_relaxed) / _sampleRate : 0.0;
}

// ---- capture ----------------------------------------------------------------------------------------------------

void HybridVoiceEngine::startRecording() {
  std::lock_guard lock(_control);
  closeOutputLocked();
  closeInputLocked();

  AAudioStreamBuilder* builder = nullptr;
  aaudio_result_t result = AAudio_createStreamBuilder(&builder);
  if (result != AAUDIO_OK) throw std::runtime_error("Can't use the audio input: " + resultText(result));
  AAudioStreamBuilder_setDirection(builder, AAUDIO_DIRECTION_INPUT);
  AAudioStreamBuilder_setSharingMode(builder, AAUDIO_SHARING_MODE_SHARED);
  AAudioStreamBuilder_setChannelCount(builder, 1);
  AAudioStreamBuilder_setFormat(builder, AAUDIO_FORMAT_PCM_FLOAT);
  AAudioStreamBuilder_setPerformanceMode(builder, AAUDIO_PERFORMANCE_MODE_NONE);
  AAudioStreamBuilder_setDataCallback(builder, &HybridVoiceEngine::inputCallback, this);
  AAudioStreamBuilder_setErrorCallback(builder, &HybridVoiceEngine::inputErrorCallback, this);
  AAudioStream* stream = nullptr;
  result = AAudioStreamBuilder_openStream(builder, &stream);
  AAudioStreamBuilder_delete(builder);
  if (result != AAUDIO_OK) throw std::runtime_error("Can't open the microphone: " + resultText(result));

  _inputChannels = std::max(1, AAudioStream_getChannelCount(stream));
  _inputFormat = AAudioStream_getFormat(stream);
  if (_inputFormat != AAUDIO_FORMAT_PCM_FLOAT && _inputFormat != AAUDIO_FORMAT_PCM_I16) {
    AAudioStream_close(stream);
    throw std::runtime_error("The microphone uses an unsupported sample format");
  }
  _sampleRate = double(AAudioStream_getSampleRate(stream));
  if (_sampleRate <= 0.0) _sampleRate = 48000.0;

  // The whole take is allocated (and touched) here, before the stream starts, so the callback only copies.
  _capacity = int64_t(kMaxSeconds * _sampleRate);
  _take.assign(size_t(_capacity), 0.0f);
  _frames.store(0, std::memory_order_release);
  _interrupted.store(false);
  _peak.store(0.0f);

  _input = stream;
  result = AAudioStream_requestStart(stream);
  if (result != AAUDIO_OK) {
    closeInputLocked();
    throw std::runtime_error("Can't start the microphone: " + resultText(result));
  }
  VM_LOG("recording at %.0f Hz, %d channel(s), format %d", _sampleRate, _inputChannels, _inputFormat);
}

void HybridVoiceEngine::stopRecording() {
  std::lock_guard lock(_control);
  closeInputLocked();
}

void HybridVoiceEngine::closeInputLocked() {
  if (_input == nullptr) return;
  stopAndClose(_input);
  _input = nullptr;
  // Give back the unused part of the 5-minute buffer.
  const int64_t frames = _frames.load(std::memory_order_acquire);
  _take.resize(size_t(frames));
  _take.shrink_to_fit();
  _capacity = frames;
}

aaudio_data_callback_result_t HybridVoiceEngine::inputCallback(AAudioStream*, void* user, void* data, int32_t frames) {
  auto* self = static_cast<HybridVoiceEngine*>(user);
  const int64_t start = self->_frames.load(std::memory_order_relaxed);
  const int64_t room = self->_capacity - start;
  const int64_t count = std::min<int64_t>(frames, std::max<int64_t>(0, room));
  const int channels = self->_inputChannels;
  float* dest = self->_take.data() + start;
  float peak = 0.0f;
  if (self->_inputFormat == AAUDIO_FORMAT_PCM_FLOAT) {
    const float* in = static_cast<const float*>(data);
    for (int64_t i = 0; i < count; ++i) {
      const float v = in[i * channels];
      dest[i] = v;
      peak = std::max(peak, std::fabs(v));
    }
  } else {
    const int16_t* in = static_cast<const int16_t*>(data);
    for (int64_t i = 0; i < count; ++i) {
      const float v = float(in[i * channels]) / 32768.0f;
      dest[i] = v;
      peak = std::max(peak, std::fabs(v));
    }
  }
  self->_frames.store(start + count, std::memory_order_release);
  storeMax(self->_peak, peak);
  if (count < frames) {
    self->_interrupted.store(true);
    return AAUDIO_CALLBACK_RESULT_STOP;
  }
  return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

void HybridVoiceEngine::inputErrorCallback(AAudioStream*, void* user, aaudio_result_t error) {
  // Usually AAUDIO_ERROR_DISCONNECTED (headset unplugged). The JS side sees the flag and stops; the stream is closed
  // there, never from this callback.
  static_cast<HybridVoiceEngine*>(user)->_interrupted.store(true);
  VM_LOG("input stream error %d", error);
}

// ---- file input (debug builds) ------------------------------------------------------------------------------------

void HybridVoiceEngine::loadWav(const std::string& path) {
  MonoAudio audio = readWavMono(path, kMaxSeconds);
  std::lock_guard lock(_control);
  closeOutputLocked();
  closeInputLocked();
  _sampleRate = audio.sampleRate;
  _take = std::move(audio.samples);
  _capacity = int64_t(_take.size());
  _frames.store(_capacity, std::memory_order_release);
  _interrupted.store(false);
  VM_LOG("loaded %s: %lld frames at %.0f Hz", path.c_str(), static_cast<long long>(_capacity), _sampleRate);
}

// ---- analysis ---------------------------------------------------------------------------------------------------

Promise<TakeAnalysis> HybridVoiceEngine::analyze() {
  auto audio = std::make_shared<vm::AudioData>();
  {
    std::lock_guard lock(_control);
    if (_input != nullptr) throw std::runtime_error("Stop recording before analysing");
    const int64_t frames = _frames.load(std::memory_order_acquire);
    if (frames <= 0) throw std::runtime_error("Nothing recorded yet");
    audio->sampleRate = _sampleRate;
    audio->channels.emplace_back(_take.begin(), _take.begin() + frames);
  }
  auto progress = _progress;
  progress->store(0.0f);

  return Promise<TakeAnalysis>::async([audio, progress]() -> TakeAnalysis {
    vm::AnalysisOptions options; // Melodic: one voice, notes + pitch
    const vm::AnalysisResult result = vm::analyzeAudio(*audio, options, [progress](float p) {
      progress->store(0.9f * std::clamp(p, 0.0f, 1.0f));
      return true;
    });
    if (result.pitch == nullptr) throw std::runtime_error("The analysis returned no pitch track");

    // The core has no level gate: it finds "notes" even in near-silence (a phone mic's noise floor). Notes quieter
    // than -60 dBFS RMS are shown as unpitched here, so a silent take reads as "no sung notes".
    constexpr float kMinNoteRms = 0.001f;
    auto isSung = [](const vm::Note& n) {
      return n.kind == vm::NoteKind::Pitched && n.detectedPitch > 0.0f && n.detectedRms >= kMinNoteRms;
    };
    vm::Track track; // the key is estimated from the sung notes only
    track.audio = audio;
    track.pitch = result.pitch;
    for (const auto& n : result.notes)
      if (isSung(n)) track.notes.push_back(n);
    const vm::KeyEstimate key = vm::detectKey({&track});
    progress->store(0.93f);
    const vm::TempoEstimate tempo = vm::detectTempo(*audio);
    progress->store(1.0f);

    std::vector<TakeNote> notes;
    notes.reserve(result.notes.size());
    bool anyPitched = false;
    for (const auto& n : result.notes) {
      const bool pitched = isSung(n);
      anyPitched = anyPitched || pitched;
      notes.emplace_back(n.srcStart, n.srcEnd, pitched ? double(n.detectedPitch) : 0.0, double(n.detectedRms));
    }

    // Pitch curve at about 100 points per second, inside pitched notes only (that is where the editor draws it), 0
    // elsewhere. Each note's curve comes from vm::computeNotePitchCurve, the same curve the plugin draws: unvoiced
    // frames inside the note are interpolated, so tracker glitches at note edges don't show as spikes.
    const vm::PitchTrack& pitch = *result.pitch;
    const double hop = pitch.hopSeconds > 0.0 ? pitch.hopSeconds : 0.01;
    const size_t step = std::max<size_t>(1, size_t(std::lround(0.01 / hop)));
    std::vector<float> frames(pitch.numFrames(), 0.0f);
    for (const auto& n : result.notes) {
      if (!isSung(n)) continue;
      const vm::NotePitchCurve c = vm::computeNotePitchCurve(pitch, n);
      for (size_t i = 0; i < c.size(); ++i) {
        const double t = c.srcTimeOf(i);
        if (t < n.srcStart || t > n.srcEnd) continue;
        const long idx = std::lround(t / hop);
        if (idx >= 0 && size_t(idx) < frames.size() && c.original[i] > 0.0f) frames[size_t(idx)] = c.original[i];
      }
    }
    std::vector<double> curve;
    curve.reserve(frames.size() / step + 1);
    for (size_t i = 0; i < frames.size(); i += step) {
      double sum = 0.0;
      int count = 0;
      for (size_t j = i; j < std::min(frames.size(), i + step); ++j) {
        if (frames[j] > 0.0f) {
          sum += frames[j];
          ++count;
        }
      }
      curve.push_back(count > 0 ? sum / count : 0.0);
    }
    // One gap at the start of every pitched note, so the curve is drawn note by note instead of as one line.
    for (const auto& n : result.notes) {
      if (!isSung(n)) continue;
      const auto k = size_t(std::max(0.0, std::floor(n.srcStart / (hop * double(step)))));
      if (k < curve.size()) curve[k] = 0.0;
    }

    return TakeAnalysis(audio->duration(), audio->sampleRate, std::move(notes), hop * double(step), std::move(curve),
                        anyPitched ? keyText(key.scale) : std::string(), double(key.confidence), anyPitched ? tempo.bpm : 0.0,
                        double(tempo.confidence));
  });
}

// ---- playback ---------------------------------------------------------------------------------------------------

void HybridVoiceEngine::play(double fromSeconds) {
  std::lock_guard lock(_control);
  closeOutputLocked();
  if (_input != nullptr) throw std::runtime_error("Stop recording before playing");
  const int64_t frames = _frames.load(std::memory_order_acquire);
  if (frames <= 1) throw std::runtime_error("Nothing to play");

  AAudioStreamBuilder* builder = nullptr;
  aaudio_result_t result = AAudio_createStreamBuilder(&builder);
  if (result != AAUDIO_OK) throw std::runtime_error("Can't use the audio output: " + resultText(result));
  AAudioStreamBuilder_setDirection(builder, AAUDIO_DIRECTION_OUTPUT);
  AAudioStreamBuilder_setSharingMode(builder, AAUDIO_SHARING_MODE_SHARED);
  AAudioStreamBuilder_setSampleRate(builder, int32_t(_sampleRate));
  AAudioStreamBuilder_setChannelCount(builder, 1);
  AAudioStreamBuilder_setFormat(builder, AAUDIO_FORMAT_PCM_FLOAT);
  AAudioStreamBuilder_setPerformanceMode(builder, AAUDIO_PERFORMANCE_MODE_NONE);
  AAudioStreamBuilder_setDataCallback(builder, &HybridVoiceEngine::outputCallback, this);
  AAudioStreamBuilder_setErrorCallback(builder, &HybridVoiceEngine::outputErrorCallback, this);
  AAudioStream* stream = nullptr;
  result = AAudioStreamBuilder_openStream(builder, &stream);
  AAudioStreamBuilder_delete(builder);
  if (result != AAUDIO_OK) throw std::runtime_error("Can't open the audio output: " + resultText(result));

  _outputChannels = std::max(1, AAudioStream_getChannelCount(stream));
  _outputFormat = AAudioStream_getFormat(stream);
  if (_outputFormat != AAUDIO_FORMAT_PCM_FLOAT && _outputFormat != AAUDIO_FORMAT_PCM_I16) {
    AAudioStream_close(stream);
    throw std::runtime_error("The audio output uses an unsupported sample format");
  }
  const double deviceRate = double(AAudioStream_getSampleRate(stream));
  // If the device didn't take the take's rate, resample linearly in the callback.
  _playStep = deviceRate > 0.0 ? _sampleRate / deviceRate : 1.0;
  _playFrames = frames;
  _playPos.store(std::clamp(fromSeconds * _sampleRate, 0.0, double(frames - 1)));
  _playing.store(true);
  _output = stream;
  result = AAudioStream_requestStart(stream);
  if (result != AAUDIO_OK) {
    closeOutputLocked();
    throw std::runtime_error("Can't start playback: " + resultText(result));
  }
}

void HybridVoiceEngine::stopPlayback() {
  std::lock_guard lock(_control);
  closeOutputLocked();
}

void HybridVoiceEngine::closeOutputLocked() {
  if (_output == nullptr) return;
  stopAndClose(_output);
  _output = nullptr;
  _playing.store(false);
}

aaudio_data_callback_result_t HybridVoiceEngine::outputCallback(AAudioStream*, void* user, void* data, int32_t frames) {
  auto* self = static_cast<HybridVoiceEngine*>(user);
  const float* take = self->_take.data();
  const int64_t last = self->_playFrames - 1;
  const double step = self->_playStep;
  const int channels = self->_outputChannels;
  const bool playing = self->_playing.load(std::memory_order_relaxed);
  double pos = self->_playPos.load(std::memory_order_relaxed);
  bool ended = !playing;

  for (int32_t f = 0; f < frames; ++f) {
    float v = 0.0f;
    if (!ended) {
      if (pos < double(last)) {
        const auto i = int64_t(pos);
        const float frac = float(pos - double(i));
        v = take[i] + (take[i + 1] - take[i]) * frac;
        pos += step;
      } else {
        ended = true;
      }
    }
    if (self->_outputFormat == AAUDIO_FORMAT_PCM_FLOAT) {
      float* out = static_cast<float*>(data) + f * channels;
      for (int c = 0; c < channels; ++c) out[c] = v;
    } else {
      int16_t* out = static_cast<int16_t*>(data) + f * channels;
      const auto s = int16_t(std::clamp(v, -1.0f, 1.0f) * 32767.0f);
      for (int c = 0; c < channels; ++c) out[c] = s;
    }
  }
  if (playing) {
    self->_playPos.store(pos, std::memory_order_relaxed);
    if (ended) self->_playing.store(false); // keeps writing silence until the JS side closes the stream
  }
  return AAUDIO_CALLBACK_RESULT_CONTINUE;
}

void HybridVoiceEngine::outputErrorCallback(AAudioStream*, void* user, aaudio_result_t error) {
  static_cast<HybridVoiceEngine*>(user)->_playing.store(false);
  VM_LOG("output stream error %d", error);
}

} // namespace margelo::nitro::app::vibemeloengine
