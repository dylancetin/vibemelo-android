import { memo, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { GestureRecognizerState, PanGestureRecognizer, View, type ViewRef } from 'nitro-ui-renderer'
import { Canvas, Group, Line, LinearGradient, Path, Rect, RoundedRect, Text, useNode } from 'nitro-ui-tgfx'
import { device, formatClock, type PinchEvent, type TakeAnalysis } from './engine'
import { isBlackKey, noteName, parseKey } from './music'
import { colors, metrics } from './theme'

const AXIS = metrics.pitchRulerWidth
const RULER = metrics.rulerHeight
const MIN_PPS = 2 // pixels per second (a 5-minute take still fits on a phone)
const MAX_PPS = 1600
const MIN_ROW = 9
const MAX_ROW = 26
const PITCH_MARGIN = 5 // semitones scrollable above/below the sung range

interface Viewport {
  pps: number // horizontal zoom, points per second
  t0: number // seconds at the left edge of the note area
  rowH: number // points per semitone
  y0: number // points scrolled from the top of the pitch range
}

interface Size {
  x: number
  y: number
  width: number
  height: number
}

/** Pitch range of the take (rounded semitones) with a margin, widened to at least enough rows to fill `size` at the
    largest row height. */
function pitchRange(analysis: TakeAnalysis, size?: Size): { lo: number; hi: number } {
  const { lo, hi } = sungRange(analysis)
  const minRows = size ? Math.ceil((size.height - RULER) / MAX_ROW) + 1 : 0
  const missing = Math.max(0, minRows - (hi - lo + 1))
  let a = lo - Math.floor(missing / 2)
  let b = hi + Math.ceil(missing / 2)
  if (a < 0) [a, b] = [0, b - a]
  if (b > 127) [a, b] = [Math.max(0, a - (b - 127)), 127]
  return { lo: a, hi: b }
}

function sungRange(analysis: TakeAnalysis): { lo: number; hi: number } {
  let lo = Infinity
  let hi = -Infinity
  for (const n of analysis.notes) {
    if (n.pitch <= 0) continue
    lo = Math.min(lo, n.pitch)
    hi = Math.max(hi, n.pitch)
  }
  if (!Number.isFinite(lo)) return { lo: 48, hi: 72 }
  return { lo: Math.max(0, Math.floor(lo) - PITCH_MARGIN), hi: Math.min(127, Math.ceil(hi) + PITCH_MARGIN) }
}

function fitViewport(analysis: TakeAnalysis, size: Size): Viewport {
  const areaW = Math.max(1, size.width - AXIS)
  const areaH = Math.max(1, size.height - RULER)
  const notes = analysis.notes
  const start = notes.length > 0 ? Math.max(0, notes[0]!.start - 0.25) : 0
  const end = notes.length > 0 ? Math.min(analysis.duration, notes[notes.length - 1]!.end + 0.25) : analysis.duration
  const pps = clamp(areaW / Math.max(0.5, end - start), MIN_PPS, MAX_PPS)
  const sungLo = sungRange(analysis)
  const { lo, hi } = pitchRange(analysis, size)
  // Fit the sung range plus a little, not the whole scrollable margin.
  const sung = Math.max(6, sungLo.hi - sungLo.lo - 2 * PITCH_MARGIN + 4)
  const rowH = clamp(areaH / sung, MIN_ROW, MAX_ROW)
  const total = (hi - lo + 1) * rowH
  // Centre the sung range.
  const centre = (hi + 0.5 - (sungLo.lo + sungLo.hi) / 2) * rowH
  const y0 = clamp(centre - areaH / 2, 0, Math.max(0, total - areaH))
  return { pps, t0: start, rowH, y0 }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v))
}

function clampViewport(v: Viewport, analysis: TakeAnalysis, size: Size): Viewport {
  const areaW = Math.max(1, size.width - AXIS)
  const areaH = Math.max(1, size.height - RULER)
  const { lo, hi } = pitchRange(analysis, size)
  const total = (hi - lo + 1) * v.rowH
  const pps = clamp(v.pps, MIN_PPS, MAX_PPS)
  const visibleSeconds = areaW / pps
  const t0 = clamp(v.t0, -visibleSeconds * 0.25, Math.max(0, analysis.duration - visibleSeconds * 0.75))
  const y0 = clamp(v.y0, 0, Math.max(0, total - areaH))
  return { pps, t0, rowH: v.rowH, y0 }
}

/** Grid step in seconds so labelled lines are at least ~70 points apart. */
function timeStep(pps: number): { major: number; minor: number } {
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]
  const major = steps.find(s => s * pps >= 70) ?? 60
  const minor = major >= 1 ? major / (major === 15 ? 3 : major === 5 || major === 10 ? 5 : 2) : major / 2
  return { major, minor }
}

function formatRuler(t: number, step: number): string {
  if (step >= 1) return formatClock(t, false)
  const s = Math.round(t * 100) / 100
  const minutes = Math.floor(s / 60)
  const rest = s - minutes * 60
  return `${minutes}:${rest < 10 ? '0' : ''}${rest.toFixed(step < 0.5 ? 2 : 1)}`
}

/**
 * Read-only piano roll: note blobs on a pitch/time grid with the pitch curve over them, a note-name axis on the left
 * and a time ruler on top. One finger scrolls; two fingers pinch-zoom horizontally (pinch comes from the native
 * DeviceBridge because NitroUI has no pinch recognizer).
 */
export const PianoRoll = memo(function PianoRoll({
  analysis,
  playing,
  getPosition,
  fitSignal,
}: {
  analysis: TakeAnalysis
  playing: boolean
  /** Playhead in seconds; polled while playing. */
  getPosition: () => number
  /** Bump to zoom back to fit. */
  fitSignal: number
}) {
  const container = useRef<ViewRef>(null)
  const touched = useRef(false)
  const [size, setSize] = useState<Size | undefined>(undefined)
  const [view, setView] = useState<Viewport | undefined>(undefined)
  const viewRef = useRef<Viewport | undefined>(undefined)
  viewRef.current = view
  const sizeRef = useRef<Size | undefined>(undefined)
  sizeRef.current = size
  const { lo, hi } = useMemo(() => pitchRange(analysis, size), [analysis, size])
  const key = useMemo(() => parseKey(analysis.key), [analysis.key])

  // The canvas size comes from layout; read it once laid out and whenever it changes (rotation).
  useEffect(() => {
    const read = () => {
      const frame = container.current?.getFrameInWindow()
      if (frame === undefined || frame.width <= 0 || frame.height <= 0) return
      const prev = sizeRef.current
      if (prev && prev.width === frame.width && prev.height === frame.height && prev.x === frame.x && prev.y === frame.y) return
      const next = { x: frame.x, y: frame.y, width: frame.width, height: frame.height }
      setSize(next)
      // Until the user has scrolled or zoomed, every new size (first layouts, rotation) fits the notes again.
      setView(v => (v === undefined || !touched.current ? fitViewport(analysis, next) : clampViewport(v, analysis, next)))
    }
    read()
    const timer = setInterval(read, 250)
    return () => clearInterval(timer)
  }, [analysis])

  useEffect(() => {
    if (fitSignal > 0 && sizeRef.current) {
      touched.current = false
      setView(fitViewport(analysis, sizeRef.current))
    }
  }, [fitSignal])

  const update = (next: Viewport) => {
    const s = sizeRef.current
    if (!s) return
    setView(clampViewport(next, analysis, s))
  }
  const updateRef = useRef(update)
  updateRef.current = update

  // ---- gestures ----
  const gesture = useRef({ pinching: false, rebase: true, offX: 0, offY: 0, base: undefined as Viewport | undefined })

  const pan = useMemo(() => {
    const recognizer = new PanGestureRecognizer()
    recognizer.maximumNumberOfTouches = 2
    recognizer.onPan = (r, target) => {
      const g = gesture.current
      const state = r.state
      if (state === GestureRecognizerState.Ended || state === GestureRecognizerState.Cancelled) {
        g.rebase = true
        return
      }
      const t = r.translation(target)
      const current = viewRef.current
      if (!current) return
      if (state === GestureRecognizerState.Began || g.rebase || g.pinching) {
        // While pinching the pinch handler owns the viewport; afterwards continue from where it left it.
        g.offX = t.x
        g.offY = t.y
        g.base = current
        g.rebase = false
        return
      }
      const base = g.base ?? current
      touched.current = true
      updateRef.current({ ...base, t0: base.t0 - (t.x - g.offX) / base.pps, y0: base.y0 - (t.y - g.offY) })
    }
    return recognizer
  }, [])
  useEffect(() => () => pan.dispose(), [pan])

  useEffect(() => {
    device.onPinch = (event: PinchEvent) => {
      const g = gesture.current
      const s = sizeRef.current
      const current = viewRef.current
      if (!s || !current) return
      if (event.phase === 0) {
        // Only pinches that start on the note area.
        const inside = event.focusX >= s.x && event.focusX <= s.x + s.width && event.focusY >= s.y && event.focusY <= s.y + s.height
        g.pinching = inside
        return
      }
      if (event.phase === 2) {
        g.pinching = false
        g.rebase = true
        return
      }
      if (!g.pinching) return
      touched.current = true
      const anchorX = Math.max(0, event.focusX - s.x - AXIS)
      const anchorT = current.t0 + anchorX / current.pps
      const pps = clamp(current.pps * event.scaleX, MIN_PPS, MAX_PPS)
      updateRef.current({ ...current, pps, t0: anchorT - anchorX / pps })
    }
    return () => {
      device.onPinch = undefined
    }
  }, [])

  // The playhead moves through a node handle, without re-rendering the scene. While playing it also pages the view
  // forward when it reaches the right edge.
  const playhead = useNode()
  const height = size?.height ?? 0
  const lastPosition = useRef(0)
  const playheadProps = (position: number, v: Viewport) => {
    const x = AXIS + (position - v.t0) * v.pps
    return { x1: x, x2: x, visible: x >= AXIS && (playing || position > 0) }
  }
  const getPositionRef = useRef(getPosition)
  getPositionRef.current = getPosition
  useEffect(() => {
    if (!view) return
    const tick = () => {
      const v = viewRef.current
      const s = sizeRef.current
      if (!v || !s) return
      const position = getPositionRef.current()
      lastPosition.current = position
      const visible = (s.width - AXIS) / v.pps
      if (playing && (position > v.t0 + visible * 0.95 || position < v.t0 - 0.05)) {
        updateRef.current({ ...v, t0: Math.max(0, position - visible * 0.1) })
        return
      }
      playhead.set(playheadProps(position, v))
    }
    tick()
    if (!playing) return
    const timer = setInterval(tick, 33)
    return () => clearInterval(timer)
  }, [playing, view, playhead])

  const scene = useMemo(() => {
    if (!size || !view) return null
    return drawScene(analysis, size, view, lo, hi, key)
  }, [analysis, size, view, lo, hi, key])

  return (
    <View ref={container} layout={{ flex: 1 }} gestureRecognizers={[pan]} style={{ background: colors.canvas }}>
      {size && view && (
        <Canvas layout={{ flex: 1 }} style={{ background: colors.canvas }}>
          {scene}
          <Group clip={{ x: AXIS, y: 0, width: size.width - AXIS, height }}>
            <Line ref={playhead} {...playheadProps(lastPosition.current, view)} y1={0} y2={height} color={colors.playhead} strokeWidth={2} />
          </Group>
        </Canvas>
      )}
    </View>
  )
})

function drawScene(
  analysis: TakeAnalysis,
  size: Size,
  v: Viewport,
  lo: number,
  hi: number,
  key: ReturnType<typeof parseKey>,
) {
  const W = size.width
  const H = size.height
  const areaW = W - AXIS
  const yOf = (midi: number) => RULER + (hi + 0.5 - midi) * v.rowH - v.y0 // centre of the semitone row
  const xOf = (t: number) => AXIS + (t - v.t0) * v.pps
  const t1 = v.t0 + areaW / v.pps

  // rows
  const rows: ReactElement[] = []
  const labels: ReactElement[] = []
  const labelEvery = v.rowH >= 11 ? 1 : 12
  const fontSize = Math.min(11, Math.max(8, v.rowH * 0.72))
  for (let m = hi; m >= lo; m--) {
    const top = yOf(m) - v.rowH / 2
    if (top > H || top + v.rowH < RULER) continue
    const pc = ((m % 12) + 12) % 12
    const fill = key ? (pc === key.tonic ? colors.canvasTonic : key.scale.includes(pc) ? colors.canvasInScale : colors.canvas) : isBlackKey(m) ? colors.canvas : colors.canvasInScale
    rows.push(<Rect key={`r${m}`} x={AXIS} y={top} width={areaW} height={v.rowH} color={fill} />)
    rows.push(<Line key={`l${m}`} x1={AXIS} y1={top + v.rowH} x2={W} y2={top + v.rowH} color={pc === 0 ? colors.gridBeat : colors.rowLine} strokeWidth={1} />)
    // key axis
    const black = isBlackKey(m)
    labels.push(<Rect key={`k${m}`} x={0} y={top} width={AXIS - 1} height={v.rowH} color={black ? colors.panel : colors.panelRaised} />)
    labels.push(<Line key={`kl${m}`} x1={0} y1={top + v.rowH} x2={AXIS - 1} y2={top + v.rowH} color={colors.window} strokeWidth={1} />)
    if (labelEvery === 1 || pc === 0) {
      labels.push(
        <Text
          key={`t${m}`}
          x={6}
          y={top + v.rowH / 2 + fontSize * 0.36}
          text={noteName(m)}
          fontSize={fontSize}
          fontWeight={pc === 0 ? 'bold' : 'normal'}
          color={pc === 0 ? colors.text : black ? colors.textFaint : colors.textDim}
        />,
      )
    }
  }

  // time grid + ruler labels
  const { major, minor } = timeStep(v.pps)
  const grid: ReactElement[] = []
  const ruler: ReactElement[] = []
  const first = Math.max(0, Math.floor(v.t0 / minor) * minor)
  for (let t = first; t <= Math.min(t1, analysis.duration + minor); t += minor) {
    const x = xOf(t)
    if (x < AXIS) continue
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6
    grid.push(<Line key={`g${t.toFixed(3)}`} x1={x} y1={RULER} x2={x} y2={H} color={isMajor ? colors.gridBar : colors.gridSub} strokeWidth={1} />)
    ruler.push(<Line key={`rt${t.toFixed(3)}`} x1={x} y1={isMajor ? 8 : 16} x2={x} y2={RULER} color={isMajor ? colors.textFaint : colors.outline} strokeWidth={1} />)
    if (isMajor) ruler.push(<Text key={`rl${t.toFixed(3)}`} x={x + 4} y={14} text={formatRuler(t, major)} fontSize={10} color={colors.textDim} />)
  }
  // end of the take
  const endX = xOf(analysis.duration)
  const tail = endX < W ? <Rect key="tail" x={Math.max(AXIS, endX)} y={RULER} width={W - Math.max(AXIS, endX)} height={H - RULER} color="#0b0c0f" opacity={0.7} /> : null

  // notes
  const blobs: ReactElement[] = []
  let lastPitch = (lo + hi) / 2
  analysis.notes.forEach((n, i) => {
    if (n.pitch > 0) lastPitch = n.pitch
    if (n.end < v.t0 || n.start > t1) return
    const x = xOf(n.start)
    const w = Math.max(3, (n.end - n.start) * v.pps - 1)
    if (n.pitch <= 0) {
      // breaths and consonants: thin grey bars at the pitch of the note before
      const h = Math.max(3, v.rowH * 0.3)
      blobs.push(<RoundedRect key={`u${i}`} x={x} y={yOf(lastPitch) - h / 2} width={w} height={h} r={h / 2} color={colors.noteUnpitched} opacity={0.6} />)
      return
    }
    const level = Math.min(1, Math.sqrt(n.level) * 3)
    const h = Math.max(5, v.rowH * (0.55 + 0.4 * level))
    const y = yOf(n.pitch) - h / 2
    const r = Math.min(h / 2, w / 2, 7)
    blobs.push(
      <RoundedRect key={`n${i}`} x={x} y={y} width={w} height={h} r={r}>
        <LinearGradient start={{ x, y }} end={{ x, y: y + h }} colors={[colors.noteFillLight, colors.noteFill]} />
      </RoundedRect>,
    )
    blobs.push(<RoundedRect key={`o${i}`} x={x} y={y} width={w} height={h} r={r} style="stroke" strokeWidth={1} color={colors.noteOutline} />)
  })

  // pitch curve over the notes, broken where the voice is unpitched. Zoomed out, one point per 2 points of width
  // (the median of the samples there) keeps the path small and readable.
  let d = ''
  let pen = false
  const hop = analysis.curveHop
  const iStart = Math.max(0, Math.floor(v.t0 / hop) - 1)
  const iEnd = Math.min(analysis.curve.length - 1, Math.ceil(t1 / hop) + 1)
  const bucketSeconds = Math.max(hop, 2 / v.pps)
  let bucket = -1
  let values: number[] = []
  let gaps = 0
  const flush = () => {
    if (bucket < 0) return
    if (values.length === 0 || gaps > values.length) {
      pen = false
    } else {
      values.sort((p, q) => p - q)
      const m = values[values.length >> 1]!
      d += `${pen ? 'L' : 'M'}${xOf((bucket + 0.5) * bucketSeconds).toFixed(1)} ${yOf(m).toFixed(1)}`
      pen = true
    }
    values = []
    gaps = 0
  }
  for (let i = iStart; i <= iEnd; i++) {
    const b = Math.floor((i * hop) / bucketSeconds)
    if (b !== bucket) {
      flush()
      bucket = b
    }
    const m = analysis.curve[i]!
    if (m > 0) values.push(m)
    else gaps++
  }
  flush()
  const curveWidth = v.pps < 40 ? 1.2 : 1.8

  return (
    <>
      <Group clip={{ x: AXIS, y: RULER, width: areaW, height: H - RULER }}>
        {rows}
        {grid}
        {blobs}
        {d.length > 0 && <Path path={d} style="stroke" strokeWidth={curveWidth} strokeJoin="round" strokeCap="round" color={colors.pitchCurve} opacity={0.9} />}
        {tail}
      </Group>
      <Group clip={{ x: 0, y: RULER, width: AXIS, height: H - RULER }}>{labels}</Group>
      <Rect x={0} y={0} width={W} height={RULER} color={colors.panel} />
      <Group clip={{ x: AXIS, y: 0, width: areaW, height: RULER }}>{ruler}</Group>
      <Line x1={0} y1={RULER - 0.5} x2={W} y2={RULER - 0.5} color={colors.outline} strokeWidth={1} />
      <Line x1={AXIS - 0.5} y1={0} x2={AXIS - 0.5} y2={H} color={colors.outline} strokeWidth={1} />
    </>
  )
}
