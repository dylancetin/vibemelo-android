import { DeviceBridge, VoiceEngine } from 'app-vibemeloengine'

export type { TakeAnalysis, TakeNote, PinchEvent } from 'app-vibemeloengine'

/** The single native engine (one take, one microphone) and the Activity bridge, shared by all screens. */
export const engine = new VoiceEngine()
export const device = new DeviceBridge()

// The Activity stopped because the user left the app (not a rotation). Playback always stops; screens add their own
// handling (the record screen ends the take) with `onActivityStop`.
const stopListeners = new Set<() => void>()
device.onActivityStop = () => {
  engine.stopPlayback()
  for (const listener of [...stopListeners]) listener()
}

/** Calls `listener` whenever the app goes to the background. Returns the unsubscribe function. */
export function onActivityStop(listener: () => void): () => void {
  stopListeners.add(listener)
  return () => {
    stopListeners.delete(listener)
  }
}

export function formatClock(seconds: number, tenths = true): string {
  const s = Math.max(0, seconds)
  const minutes = Math.floor(s / 60)
  const rest = s - minutes * 60
  const whole = Math.floor(rest)
  const secs = whole < 10 ? `0${whole}` : `${whole}`
  return tenths ? `${minutes}:${secs}.${Math.floor((rest - whole) * 10)}` : `${minutes}:${secs}`
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
