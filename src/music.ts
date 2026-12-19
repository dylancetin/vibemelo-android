const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const
const PITCH_CLASS: Record<string, number> = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, F: 5, 'E#': 5, 'F#': 6, Gb: 6,
  G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
}
const MAJOR = [0, 2, 4, 5, 7, 9, 11]
const MINOR = [0, 2, 3, 5, 7, 8, 10]

/** "C4" for MIDI 60. */
export function noteName(midi: number): string {
  const n = Math.round(midi)
  return `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`
}

export function isBlackKey(midi: number): boolean {
  const pc = ((Math.round(midi) % 12) + 12) % 12
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10
}

export interface KeyInfo {
  tonic: number
  scale: number[] // pitch classes relative to C
}

/** Parses the engine's key text ("A minor", "F# major"). Undefined for an empty or unknown key. */
export function parseKey(text: string): KeyInfo | undefined {
  const [name, mode] = text.split(' ')
  const tonic = name === undefined ? undefined : PITCH_CLASS[name]
  if (tonic === undefined) return undefined
  const steps = mode?.toLowerCase().startsWith('minor') ? MINOR : MAJOR
  return { tonic, scale: steps.map(step => (tonic + step) % 12) }
}
