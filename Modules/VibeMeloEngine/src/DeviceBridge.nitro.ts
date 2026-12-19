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

/**
 * The few things that need the Android Activity: the microphone permission, pinch events, the Activity stopping,
 * keeping the screen on and the debug WAV input.
 */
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

  /**
   * Called when the Activity stops because the user left it (Home, Back, another app or the lock screen on top).
   * Not called for a rotation or other configuration change.
   */
  onActivityStop?: () => void

  /** Keeps the screen on while true (sets FLAG_KEEP_SCREEN_ON on the Activity window, also after a rotation). */
  setKeepScreenOn(on: boolean): void

  /** Debug builds only: a WAV path passed with `--es wav <path>` when launching the app. Undefined otherwise. */
  debugInputWav(): string | undefined
}
