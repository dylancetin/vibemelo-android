import { useEffect, useRef, useState } from 'react'
import { Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Button, useTap } from './Button'
import { device, engine, errorMessage, formatClock, onActivityStop } from './engine'
import { colors } from './theme'

type Permission = 'unknown' | 'granted' | 'denied' | 'blocked'

const METER_FLOOR_DB = -60
/** Taps closer together than this count as one (a double tap must not ask for the permission twice). */
const DEBOUNCE_MS = 1000
export const BACKGROUND_NOTICE = 'Recording stopped because VibeMelo went to the background.'

/**
 * Record screen: one big record/stop button, the elapsed time and a live input meter. Calls `onRecorded` after stop,
 * with a notice when the take ended for a reason other than the stop button.
 */
export function RecordScreen({ onRecorded, notice }: { onRecorded: (notice?: string) => void; notice?: string }) {
  const insets = useSafeAreaInsets()
  const [recording, setRecording] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0) // 0..1 on the meter's dB scale
  const [permission, setPermission] = useState<Permission>(() => (device.hasRecordPermission() ? 'granted' : 'unknown'))
  const [message, setMessage] = useState<string | undefined>(notice)
  // The start (permission request) in flight, if any.
  const starting = useRef<{ id: number; since: number } | undefined>(undefined)
  useEffect(() => setMessage(notice), [notice])

  const stop = (reason?: string) => {
    engine.stopRecording()
    setRecording(false)
    setLevel(0)
    if (engine.recordedSeconds < 0.5) {
      setMessage(`${reason !== undefined ? `${reason} ` : ''}That take was too short. Hold a note for at least a second.`)
      return
    }
    onRecorded(reason)
  }
  const stopRef = useRef(stop)
  stopRef.current = stop

  // Leaving the app ends the take (the input would only record silence in the background) and analyses it.
  useEffect(
    () =>
      onActivityStop(() => {
        if (engine.isRecording) stopRef.current(BACKGROUND_NOTICE)
      }),
    [],
  )

  // Keep the screen on for the length of the take.
  useEffect(() => {
    if (!recording) return
    device.setKeepScreenOn(true)
    return () => device.setKeepScreenOn(false)
  }, [recording])

  // Poll the engine while recording: time, meter, and a stop forced by a full buffer or a lost device.
  useEffect(() => {
    if (!recording) return
    let shown = 0
    const timer = setInterval(() => {
      setSeconds(engine.recordedSeconds)
      const peak = engine.inputLevel
      const db = peak > 0 ? 20 * Math.log10(peak) : METER_FLOOR_DB
      const target = Math.min(1, Math.max(0, (db - METER_FLOOR_DB) / -METER_FLOOR_DB))
      shown = target > shown ? target : Math.max(target, shown - 0.04)
      setLevel(shown)
      if (engine.recordingInterrupted) {
        clearInterval(timer)
        stop()
      }
    }, 33)
    return () => clearInterval(timer)
  }, [recording])

  const start = async () => {
    const pending = starting.current
    if (pending !== undefined && Date.now() - pending.since < DEBOUNCE_MS) return
    // A tap that reaches this screen means no permission dialog covers it, so an older request that is still pending
    // will never be answered (its result was lost): forget it rather than leave the button dead.
    const id = (pending?.id ?? 0) + 1
    starting.current = { id, since: Date.now() }
    try {
      if (!device.hasRecordPermission()) {
        const granted = await device.requestRecordPermission()
        if (starting.current?.id !== id) return
        if (!granted) {
          setPermission(device.isRecordPermissionBlocked() ? 'blocked' : 'denied')
          return
        }
      }
      setPermission('granted')
      setMessage(undefined)
      engine.startRecording()
      setSeconds(0)
      setRecording(true)
    } catch (error) {
      setMessage(errorMessage(error))
    } finally {
      if (starting.current?.id === id) starting.current = undefined
    }
  }

  const tap = useTap(() => {
    if (recording) stop()
    else start().catch(error => setMessage(errorMessage(error)))
  })

  const permissionText =
    permission === 'denied'
      ? 'VibeMelo needs the microphone to record your voice. Tap the record button to allow it.'
      : permission === 'blocked'
        ? 'Microphone access is turned off for VibeMelo. Allow it in Settings → Permissions → Microphone.'
        : undefined

  return (
    <View
      layout={{ flex: 1, alignItems: 'center', paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24, paddingHorizontal: 24 }}
      style={{ background: colors.window }}
    >
      <Text fontSize={28} fontWeight="bold" color={colors.text} numberOfLines={1}>
        VibeMelo
      </Text>
      <Text fontSize={15} color={colors.textDim} layout={{ marginTop: 6 }} numberOfLines={1}>
        {recording ? 'Recording… tap to stop' : 'Sing a melody, then see its notes'}
      </Text>

      <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', alignSelf: 'stretch' }}>
        <Text fontSize={56} fontWeight="medium" color={recording ? colors.text : colors.textDim} numberOfLines={1}>
          {formatClock(seconds)}
        </Text>

        <View
          gestureRecognizers={tap}
          layout={{ width: 148, height: 148, marginTop: 36, justifyContent: 'center', alignItems: 'center', borderWidth: 4 }}
          style={{ background: colors.panelRaised, borderColor: recording ? colors.record : colors.outline, cornerRadius: 74 }}
        >
          <View
            layout={recording ? { width: 50, height: 50 } : { width: 92, height: 92 }}
            style={{ background: colors.record, cornerRadius: recording ? 10 : 46 }}
          />
        </View>
        <Text fontSize={14} color={colors.textFaint} layout={{ marginTop: 14 }} numberOfLines={1}>
          {recording ? 'Stop' : 'Record'}
        </Text>

        <View layout={{ marginTop: 32, alignSelf: 'stretch', height: 10 }} style={{ background: colors.panel, cornerRadius: 5 }}>
          <View
            layout={{ height: 10, width: `${Math.round(level * 100)}%` }}
            style={{ background: level > 0.95 ? colors.danger : level > 0.8 ? colors.warn : colors.accent, cornerRadius: 5 }}
          />
        </View>
        <Text fontSize={12} color={colors.textFaint} layout={{ marginTop: 6 }} numberOfLines={1}>
          {recording ? 'Input level' : `Mono, up to ${formatClock(engine.maxSeconds, false)}`}
        </Text>
      </View>

      {permissionText !== undefined && (
        <View layout={{ alignSelf: 'stretch', padding: 14, borderWidth: 1, marginBottom: 12 }} style={{ background: colors.panel, borderColor: colors.warn, cornerRadius: 10 }}>
          <Text fontSize={14} color={colors.text}>
            {permissionText}
          </Text>
          {permission === 'blocked' && (
            <View layout={{ marginTop: 12, alignItems: 'flex-start' }}>
              <Button label="Open settings" onPress={() => device.openAppSettings()} />
            </View>
          )}
        </View>
      )}
      {message !== undefined && permissionText === undefined && (
        <Text fontSize={14} color={colors.warn} layout={{ marginBottom: 12 }} textAlign="center">
          {message}
        </Text>
      )}
    </View>
  )
}
