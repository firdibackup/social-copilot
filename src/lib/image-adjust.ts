/**
 * Photo adjustments on an image layer, applied as a canvas filter when the slide is drawn (editor, Simpan, export).
 * Tones are -100..100 around 0 (no change); blur is in canvas px.
 */
export interface ImageAdjust {
  brightness: number
  contrast: number
  saturation: number
  blur: number
}

export const ADJUST_LIMITS = { tone: { min: -100, max: 100 }, blur: { min: 0, max: 40 } } as const
export const NEUTRAL_ADJUST: ImageAdjust = { brightness: 0, contrast: 0, saturation: 0, blur: 0 }
const KEYS = ['brightness', 'contrast', 'saturation', 'blur'] as const

const within = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

/** The adjustment, or null when the value is not a valid one (unknown keys, out of range). */
export function parseImageAdjust(v: unknown): ImageAdjust | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  const value = v as Record<string, unknown>
  if (Object.keys(value).some((key) => !(KEYS as readonly string[]).includes(key))) return null
  const { tone, blur } = ADJUST_LIMITS
  if (!KEYS.every((key) => key === 'blur' ? within(value[key], blur.min, blur.max) : within(value[key], tone.min, tone.max))) return null
  return { brightness: value.brightness as number, contrast: value.contrast as number,
    saturation: value.saturation as number, blur: value.blur as number }
}

export const isNeutralAdjust = (a: ImageAdjust) => KEYS.every((key) => a[key] === 0)

/** A CSS/canvas filter string; `scale` turns canvas px of blur into the drawing's px. */
export function imageFilterCss(a: ImageAdjust, scale = 1): string {
  if (isNeutralAdjust(a)) return 'none'
  const parts = [
    a.brightness ? `brightness(${1 + a.brightness / 100})` : '',
    a.contrast ? `contrast(${1 + a.contrast / 100})` : '',
    a.saturation ? `saturate(${1 + a.saturation / 100})` : '',
    a.blur ? `blur(${a.blur * scale}px)` : '',
  ]
  return parts.filter(Boolean).join(' ')
}
