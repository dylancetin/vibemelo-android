import { DeviceBridge, VoiceEngine } from 'app-vibemeloengine'

export type { TakeAnalysis, TakeNote, PinchEvent } from 'app-vibemeloengine'

/** The single native engine (one take, one microphone) and the Activity bridge, shared by all screens. */
export const engine = new VoiceEngine()
export const device = new DeviceBridge()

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
