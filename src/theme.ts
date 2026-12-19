// VibeMelo's own look, taken from the plugin's Source/UI/Theme.h (vibemelo submodule). One dark theme.
export const colors = {
  window: '#101216',
  panel: '#171a20',
  panelRaised: '#1e222a',
  control: '#262b35',
  controlActive: '#3a4152',
  outline: '#2b303b',

  canvas: '#13151a', // rows outside the key
  canvasInScale: '#191c23', // rows of scale notes
  canvasTonic: '#1e222b', // rows of the tonic
  gridBar: '#343a47',
  gridBeat: '#262b35',
  gridSub: '#1d2129',
  rowLine: '#1c1f26',

  text: '#e7e9ef',
  textDim: '#9198a8',
  textFaint: '#5d6475',

  accent: '#35d0ba',
  accentDeep: '#1f8f86',
  playhead: '#ff5c8a',
  warn: '#ffb454',
  danger: '#ff6b6b',
  ok: '#6ee7a0',
  record: '#ff4d5e',

  noteFill: '#2aa89a',
  noteFillLight: '#5fe3cf',
  noteOutline: '#0c5f58',
  noteUnpitched: '#5b6b7d',
  pitchCurve: '#d8fff8',
} as const

export const metrics = {
  rulerHeight: 24,
  pitchRulerWidth: 46,
  gap: 8,
  corner: 5,
} as const
