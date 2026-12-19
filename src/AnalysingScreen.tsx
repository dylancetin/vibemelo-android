import { useEffect, useState } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import { engine, formatClock } from './engine'
import { colors } from './theme'

/** Shown while the take is analysed on a native thread. */
export function AnalysingScreen({ source, notice }: { source: string; notice?: string }) {
  const [progress, setProgress] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setProgress(engine.analysisProgress), 50)
    return () => clearInterval(timer)
  }, [])
  return (
    <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 40 }} style={{ background: colors.window }}>
      <Text fontSize={22} fontWeight="semibold" color={colors.text} numberOfLines={1}>
        Analysing…
      </Text>
      <Text fontSize={14} color={colors.textDim} layout={{ marginTop: 8 }} numberOfLines={1}>
        {`Finding notes, key and tempo in ${source} (${formatClock(engine.recordedSeconds, false)})`}
      </Text>
      <View layout={{ marginTop: 28, alignSelf: 'stretch', height: 8 }} style={{ background: colors.panel, cornerRadius: 4 }}>
        <View layout={{ height: 8, width: `${Math.round(progress * 100)}%` }} style={{ background: colors.accent, cornerRadius: 4 }} />
      </View>
      <Text fontSize={13} color={colors.textFaint} layout={{ marginTop: 8 }} numberOfLines={1}>
        {`${Math.round(progress * 100)}%`}
      </Text>
      {notice !== undefined && (
        <Text fontSize={14} color={colors.warn} layout={{ marginTop: 24 }} textAlign="center">
          {notice}
        </Text>
      )}
    </View>
  )
}
