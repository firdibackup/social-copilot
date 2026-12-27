/** Easing, keyframes and the enter/exit animations of overlays and texts. Pure. */
import type { Anim, Ease, Keyframe, Transform } from '../doc'

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const lerp = (from: number, to: number, t: number) => from + (to - from) * t

export function ease(kind: Ease, t: number): number {
  const x = clamp(t, 0, 1)
  switch (kind) {
    case 'in': return x * x * x
    case 'out': return 1 - (1 - x) ** 3
    case 'inOut': return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2
    case 'hold': return x >= 1 ? 1 : 0
    default: return x
  }
}

const PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const

/**
 * The transform `localMs` after the item's start. Each property moves between the keyframes that set it; a
 * keyframe's `ease` shapes the way to the next one ('hold' keeps the value until then). Before the first and after
 * the last keyframe the nearest value holds.
 */
export function keyframed(base: Transform, keyframes: readonly Keyframe[], localMs: number): Transform {
  if (keyframes.length === 0) return base
  const sorted = [...keyframes].sort((a, b) => a.atMs - b.atMs)
  const out = { ...base }
  for (const prop of PROPS) {
    const points = sorted.filter((frame) => frame[prop] !== undefined)
    if (points.length === 0) continue
    let before = points[0]
    let after: Keyframe | undefined
    for (const point of points) {
      if (point.atMs <= localMs) before = point
      else { after = point; break }
    }
    const from = before[prop]!
    out[prop] = !after || localMs <= before.atMs ? from : lerp(from, after[prop]!, ease(before.ease, (localMs - before.atMs) / (after.atMs - before.atMs)))
  }
  return out
}

/** How long an enter or exit takes: at most a third of the item, so both fit with a still middle. */
export const animMs = (durationMs: number) => Math.min(350, durationMs / 3)
/** Typewriter is as long as the text needs, within 60 % of the item. */
export const typewriterMs = (durationMs: number, chars: number) => Math.min(Math.max(1, chars) * 45, durationMs * 0.6)

export interface Animated extends Transform {
  /** Share of the characters shown (typewriter); 1 for everything else. */
  reveal: number
}

const overshoot = (t: number) => { const s = 1.9; const x = t - 1; return x * x * ((s + 1) * x + s) + 1 }

function bounceOut(t: number): number {
  const n = 7.5625
  const d = 2.75
  if (t < 1 / d) return n * t * t
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375
  return n * (t -= 2.625 / d) * t + 0.984375
}

/** `presence` goes 0 (gone) to 1 (fully there). A slide keeps going its own way on the way out. */
function apply(state: Animated, anim: Anim, presence: number, leaving: boolean): void {
  if (anim === 'none' || presence >= 1) return
  const p = clamp(presence, 0, 1)
  const out = ease('out', p)
  // Coming in it starts behind its place; going out it ends ahead of it.
  const travel = 0.08 * (1 - out) * (leaving ? -1 : 1)
  switch (anim) {
    case 'fade': state.opacity *= p; break
    case 'pop': state.scale *= Math.max(0, lerp(0.4, 1, overshoot(p))); state.opacity *= clamp(p * 2, 0, 1); break
    // The name is the direction of travel.
    case 'slideUp': state.y += travel; state.opacity *= out; break
    case 'slideDown': state.y -= travel; state.opacity *= out; break
    case 'slideLeft': state.x += travel * 2; state.opacity *= out; break
    case 'slideRight': state.x -= travel * 2; state.opacity *= out; break
    case 'bounce': state.y -= 0.12 * (1 - bounceOut(p)); state.opacity *= clamp(p * 3, 0, 1); break
    case 'typewriter': state.reveal = Math.min(state.reveal, p); break
  }
}

/** Keyframes first, then the way in and the way out. */
export function itemState(
  item: { durationMs: number; transform: Transform; keyframes: readonly Keyframe[]; enter: Anim; exit: Anim },
  localMs: number,
  chars = 0,
): Animated {
  const state: Animated = { ...keyframed(item.transform, item.keyframes, localMs), reveal: 1 }
  const enterMs = item.enter === 'typewriter' ? typewriterMs(item.durationMs, chars) : animMs(item.durationMs)
  const exitMs = item.exit === 'typewriter' ? typewriterMs(item.durationMs, chars) : animMs(item.durationMs)
  if (enterMs > 0) apply(state, item.enter, localMs / enterMs, false)
  if (exitMs > 0) apply(state, item.exit, (item.durationMs - localMs) / exitMs, true)
  return state
}
