import { Android, type HybridObject } from 'nitro-core'

export * from '#nitro/DeviceBridge'

export interface PinchEvent {
  /** 0 = began, 1 = changed, 2 = ended. */
  phase: number
  /** Scale since the previous event (1 = unchanged). */
  scaleX: number
  scaleY: number
  /** Focal point in window coordinates, points. */
  focusX: number
  focusY: number
}

/** The few things that need the Android Activity: the microphone permission, pinch events and the debug WAV input. */
@Android({ language: 'kotlin', implementation: { className: 'HybridDeviceBridge' } })
export declare class DeviceBridge extends HybridObject {
  public constructor()

  hasRecordPermission(): boolean
  /** Asks for RECORD_AUDIO. Resolves with whether it is granted. */
  requestRecordPermission(): Promise<boolean>
  /** True when Android will no longer show the permission dialog (denied with "don't ask again"). */
  isRecordPermissionBlocked(): boolean
  /** Opens this app's page in system settings. */
  openAppSettings(): void

  /** Two-finger pinch anywhere in the window. Set to undefined to stop listening. */
  onPinch?: (event: PinchEvent) => void

  /** Debug builds only: a WAV path passed with `--es wav <path>` when launching the app. Undefined otherwise. */
  debugInputWav(): string | undefined
}
