import { useEffect, useMemo, useRef } from 'react'
import { TapGestureRecognizer, Text, View, type LayoutLength } from 'nitro-ui-renderer'
import { colors } from './theme'

/** Calls the latest `onPress` from a recognizer that lives as long as the component. */
export function useTap(onPress: () => void): TapGestureRecognizer[] {
  const latest = useRef(onPress)
  latest.current = onPress
  const recognizers = useMemo(() => {
    const tap = new TapGestureRecognizer()
    tap.onTap = () => latest.current()
    return [tap]
  }, [])
  useEffect(() => () => recognizers.forEach(r => r.dispose()), [recognizers])
  return recognizers
}

export function Button({
  label,
  onPress,
  kind = 'secondary',
  width,
  disabled = false,
}: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary'
  width?: LayoutLength
  disabled?: boolean
}) {
  const tap = useTap(() => {
    if (!disabled) onPress()
  })
  const primary = kind === 'primary'
  return (
    <View
      gestureRecognizers={tap}
      layout={{ height: 44, paddingHorizontal: 18, width, justifyContent: 'center', alignItems: 'center', borderWidth: primary ? 0 : 1 }}
      style={{
        background: primary ? colors.accent : colors.control,
        borderColor: colors.outline,
        cornerRadius: 10,
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <Text fontSize={15} fontWeight="semibold" color={primary ? colors.window : colors.text} numberOfLines={1}>
        {label}
      </Text>
    </View>
  )
}
