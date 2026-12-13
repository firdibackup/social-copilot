/**
 * Visual effects shared by design nodes and editable slide layers, so a slide layer carries them to the node
 * renderer unchanged. Pure: no DOM.
 */
export type Color = { srgb: { r: number; g: number; b: number; a: number } }
/**
 * At most one effect of each kind per node. `backdropBlur` blurs what lies behind a closed shape (not lines or open paths).
 * A `fade` keeps the node fully visible up to `start` and is transparent from `end` on (fractions of the node box);
 * linear fades use the Paint angle convention (0 = towards the right, 90 = towards the bottom), radial ones run from
 * the centre to the farthest corner and ignore `angle`.
 */
export type Effect =
  | { kind: 'shadow'; dx: number; dy: number; blur: number; color: Color; opacity: number }
  | { kind: 'blur'; radius: number }
  | { kind: 'backdropBlur'; radius: number }
  | { kind: 'fade'; type: 'linear' | 'radial'; angle: number; start: number; end: number }
export type EffectKind = Effect['kind']
export const EFFECT_LIMITS = { blur: { max: 100 }, fadeAngle: { min: -360, max: 360 }, count: 8 } as const

type Obj = Record<string, unknown>
const object = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const keys = (v: Obj, allowed: string[]) => Object.keys(v).every((key) => allowed.includes(key))
const number = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max

export function isColor(v: unknown): v is Color {
  if (!object(v) || !keys(v, ['srgb']) || !object(v.srgb)) return false
  const channels = v.srgb
  return keys(channels, ['r', 'g', 'b', 'a']) && ['r', 'g', 'b', 'a'].every((key) => number(channels[key], 0, 1))
}

function isEffect(v: unknown): v is Effect {
  if (!object(v)) return false
  if (v.kind === 'shadow') return keys(v, ['kind', 'dx', 'dy', 'blur', 'color', 'opacity'])
    && number(v.dx, -512, 512) && number(v.dy, -512, 512) && number(v.blur, 0, 512) && isColor(v.color) && number(v.opacity, 0, 1)
  if (v.kind === 'blur' || v.kind === 'backdropBlur') return keys(v, ['kind', 'radius']) && number(v.radius, 0, EFFECT_LIMITS.blur.max)
  return v.kind === 'fade' && keys(v, ['kind', 'type', 'angle', 'start', 'end']) && (v.type === 'linear' || v.type === 'radial')
    && number(v.angle, EFFECT_LIMITS.fadeAngle.min, EFFECT_LIMITS.fadeAngle.max)
    && number(v.start, 0, 1) && number(v.end, 0, 1) && v.start < v.end
}

/** A valid effect list: known effects, one per kind, and a backdrop blur only on an outline that is `closed`. */
export function isEffectList(v: unknown, closed: boolean): v is Effect[] {
  if (!Array.isArray(v) || v.length > EFFECT_LIMITS.count || !v.every(isEffect)) return false
  const kinds = v.map((item) => item.kind)
  return new Set(kinds).size === kinds.length && (closed || !kinds.includes('backdropBlur'))
}

export type FadeEffect = Extract<Effect, { kind: 'fade' }>
export type FadeDirection = 'top' | 'bottom' | 'left' | 'right' | 'center'
/** Each direction is where the node fades out to, as a Paint angle (0 = right, 90 = down), or radial for the edges. */
export const FADE_DIRECTIONS: Record<FadeDirection, { type: 'linear' | 'radial'; angle: number }> = {
  top: { type: 'linear', angle: 270 }, bottom: { type: 'linear', angle: 90 }, left: { type: 'linear', angle: 180 },
  right: { type: 'linear', angle: 0 }, center: { type: 'radial', angle: 0 },
}
export const fadeDirection = (fade: FadeEffect): FadeDirection => fade.type === 'radial' ? 'center'
  : (Object.keys(FADE_DIRECTIONS) as FadeDirection[]).find(key => key !== 'center' && FADE_DIRECTIONS[key].angle === ((fade.angle % 360) + 360) % 360) ?? 'bottom'
/** What an effect starts as when switched on. */
export const EFFECT_DEFAULTS = {
  blur: { kind: 'blur', radius: 8 },
  backdropBlur: { kind: 'backdropBlur', radius: 24 },
  fade: { kind: 'fade', ...FADE_DIRECTIONS.bottom, start: 0.5, end: 1 },
  shadow: { kind: 'shadow', dx: 0, dy: 16, blur: 40, color: { srgb: { r: 0.09, g: 0.094, b: 0.153, a: 1 } }, opacity: 0.25 },
} as const satisfies Record<EffectKind, Effect>

/** `list` with the effect of `kind` replaced by `next` (or removed), the others and their order kept. */
export function withEffect(list: readonly Effect[], kind: EffectKind, next: Effect | null): Effect[] {
  const kept = list.filter(effect => effect.kind !== kind)
  const at = list.findIndex(effect => effect.kind === kind)
  return next ? (at < 0 ? [...kept, next] : [...kept.slice(0, at), next, ...kept.slice(at)]) : kept
}
