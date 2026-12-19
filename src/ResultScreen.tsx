import { useCallback, useEffect, useState } from 'react'
import { Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import { Button } from './Button'
import { device, engine, errorMessage, formatClock, type TakeAnalysis } from './engine'
import { PianoRoll } from './PianoRoll'
import { colors } from './theme'

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <View layout={{ paddingHorizontal: 12, paddingVertical: 6, marginRight: 8, borderWidth: 1 }} style={{ background: colors.panelRaised, borderColor: colors.outline, cornerRadius: 8 }}>
      <Text fontSize={11} color={colors.textFaint} numberOfLines={1}>
        {label}
      </Text>
      <Text fontSize={17} fontWeight="semibold" color={colors.text} numberOfLines={1}>
        {value}
      </Text>
    </View>
  )
}

/** The analysed take: key and tempo, the piano roll, playback and "Record again". */
export function ResultScreen({
  analysis,
  notice,
  onRecordAgain,
}: {
  analysis: TakeAnalysis
  /** Shown under the controls until Play, e.g. why the recording stopped. */
  notice?: string
  onRecordAgain: () => void
}) {
  const insets = useSafeAreaInsets()
  const [playing, setPlaying] = useState(false)
  const [position, setPosition] = useState(0)
  const [fitSignal, setFitSignal] = useState(0)
  const [message, setMessage] = useState<string | undefined>(notice)
  const pitched = analysis.notes.filter(n => n.pitch > 0).length

  // Time readout while playing (the playhead itself is driven inside the piano roll).
  useEffect(() => {
    if (!playing) return
    const timer = setInterval(() => {
      setPosition(engine.playbackPosition)
      if (!engine.isPlaying) {
        engine.stopPlayback()
        setPlaying(false)
        setPosition(0)
      }
    }, 100)
    return () => clearInterval(timer)
  }, [playing])

  useEffect(() => () => engine.stopPlayback(), [])

  // Keep the screen on while playing. Leaving the app stops playback (engine.ts); the poll above notices.
  useEffect(() => {
    if (!playing) return
    device.setKeepScreenOn(true)
    return () => device.setKeepScreenOn(false)
  }, [playing])

  const togglePlay = () => {
    try {
      if (playing) {
        engine.stopPlayback()
        setPlaying(false)
        setPosition(0)
      } else {
        engine.play(0)
        setMessage(undefined)
        setPlaying(true)
      }
    } catch (error) {
      setMessage(errorMessage(error))
    }
  }

  const getPosition = useCallback(() => (engine.isPlaying ? engine.playbackPosition : 0), [])

  return (
    <View layout={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }} style={{ background: colors.window }}>
      <View layout={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 }} style={{ background: colors.panel }}>
        <Chip label="Key" value={analysis.key.length > 0 ? analysis.key : '—'} />
        <Chip label="Tempo" value={analysis.bpm > 0 ? `${Math.round(analysis.bpm)} BPM` : '—'} />
        <Chip label="Notes" value={`${pitched}`} />
      </View>
      <View layout={{ height: 1 }} style={{ background: colors.outline }} />

      {pitched === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 }}>
          <Text fontSize={16} color={colors.textDim} textAlign="center">
            No sung notes found in this take. Try again closer to the microphone.
          </Text>
        </View>
      ) : (
        <PianoRoll analysis={analysis} playing={playing} getPosition={getPosition} fitSignal={fitSignal} />
      )}

      <View layout={{ height: 1 }} style={{ background: colors.outline }} />
      <View layout={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10, gap: 8 }} style={{ background: colors.panel }}>
        <Button label={playing ? 'Stop' : 'Play'} kind="primary" width={92} onPress={togglePlay} />
        <Text fontSize={14} color={colors.textDim} layout={{ flex: 1 }} numberOfLines={1}>
          {`${formatClock(position, false)} / ${formatClock(analysis.duration, false)}`}
        </Text>
        <Button label="Fit" onPress={() => setFitSignal(s => s + 1)} />
        <Button
          label="Record again"
          onPress={() => {
            engine.stopPlayback()
            onRecordAgain()
          }}
        />
      </View>
      {message !== undefined && (
        <Text fontSize={13} color={colors.warn} layout={{ paddingHorizontal: 12, paddingBottom: 8 }} numberOfLines={2}>
          {message}
        </Text>
      )}
    </View>
  )
}
