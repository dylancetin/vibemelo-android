import { Android, type HybridObject } from 'nitro-core'

export * from '#nitro/VoiceEngine'

/** One analysed note of the take. Times in seconds from the start of the take. */
export interface TakeNote {
  start: number
  end: number
  /** Pitch centre as fractional MIDI (69 = A4). 0 for unpitched notes (breaths, consonants). */
  pitch: number
  /** Linear RMS level of the note, 0..1. */
  level: number
}

export interface TakeAnalysis {
  /** Length of the take in seconds. */
  duration: number
  sampleRate: number
  notes: TakeNote[]
  /** Seconds between two points of `curve`. */
  curveHop: number
  /** Pitch curve, fractional MIDI per point; 0 where the voice is unpitched. */
  curve: number[]
  /** For example "A minor". */
  key: string
  keyConfidence: number
  bpm: number
  tempoConfidence: number
}

/**
 * Records and plays one mono take with AAudio and analyses it with VibeMelo's C++ core.
 * State readers are cheap and meant to be polled from a timer.
 */
@Android({
  language: 'c++',
  implementation: {
    className: 'HybridVoiceEngine',
    include: '<VibeMeloEngine/HybridVoiceEngine.hpp>',
  },
})
export declare class VoiceEngine extends HybridObject {
  public constructor()

  /** Opens the microphone and starts a new take (replacing the old one). Throws if the input can't be opened. */
  startRecording(): void
  /** Stops recording; the take stays in memory. */
  stopRecording(): void
  readonly isRecording: boolean
  /** Seconds recorded so far (or the length of the take when stopped). */
  readonly recordedSeconds: number
  /** Longest take the buffer holds, in seconds. Recording stops by itself there. */
  readonly maxSeconds: number
  /** Input peak level 0..1 since the last read. */
  readonly inputLevel: number
  /** True when the input stream stopped by itself (buffer full or device lost). */
  readonly recordingInterrupted: boolean

  /** Replaces the take with a WAV file (PCM 16/24/32 bit or float). Throws if it can't be read. */
  loadWav(path: string): void

  /** Analyses the take off the JS thread. */
  analyze(): Promise<TakeAnalysis>
  /** Progress of the running analysis, 0..1. */
  readonly analysisProgress: number

  /** Plays the take from `fromSeconds`. Throws if the output can't be opened. */
  play(fromSeconds: number): void
  stopPlayback(): void
  readonly isPlaying: boolean
  /** Playback position in seconds. */
  readonly playbackPosition: number
}
