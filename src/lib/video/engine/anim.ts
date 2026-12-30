/**
 * Easing, keyframes and the animations of overlays and texts. Pure. The loops and the ways in and out from `flyUp` to
 * `glitch` follow CanCut 0.5.2 (MIT, see fx/LICENSE-CANCUT.txt).
 */
import type { Anim, Ease, Keyframe, Loop, Transform } from '../doc'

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
  /** The part of its width that shows, from and to a share of it. */
  wipe?: readonly [number, number]
  /** Strength of these effects on it, 0 to 1. */
  blur?: number
  glitch?: number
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
    // Coming in it starts outside the frame; going out it leaves on the other side.
    case 'flyLeft': state.x += (1 - out) * (leaving ? -1 : 1); break
    case 'flyRight': state.x -= (1 - out) * (leaving ? -1 : 1); break
    case 'flyUp': state.y += (1 - out) * (leaving ? -1 : 1); break
    case 'flyDown': state.y -= (1 - out) * (leaving ? -1 : 1); break
    case 'zoomIn': state.scale *= 0.3 + 0.7 * out; state.opacity *= Math.min(1, p * 2); break
    case 'zoomOut': state.scale *= 2 - out; state.opacity *= Math.min(1, p * 2); break
    case 'spin': state.rotation -= (1 - out) * (leaving ? -180 : 180); state.scale *= 0.2 + 0.8 * out; state.opacity *= Math.min(1, p * 2); break
    // A damped spring that ends on its own size.
    case 'spring': state.scale *= Math.max(0, 1 - Math.exp(-6 * p) * Math.cos(14 * p) * (1 - p)); break
    case 'blur': state.blur = Math.max(state.blur ?? 0, 1 - p); state.opacity *= Math.min(1, p * 1.5); break
    case 'glitch': state.glitch = Math.max(state.glitch ?? 0, 1 - p); state.opacity *= Math.min(1, p * 3); break
    case 'wipe': state.wipe = leaving ? [1 - out, 1] : [0, out]; break
  }
}

/** `t` in rounds of a second. */
function repeat(state: Animated, loop: Loop, t: number): void {
  const wave = Math.sin(t * Math.PI * 2)
  const round = t - Math.floor(t)
  const beat = (at: number) => Math.exp(-(((round - at) / 0.06) ** 2))
  switch (loop) {
    case 'pulse': state.scale *= 1 + 0.08 * wave; break
    case 'sway': state.rotation += 7 * wave; break
    case 'float': state.y += 0.025 * wave; break
    case 'shake':
      state.x += 0.008 * Math.sin(t * 41)
      state.y += 0.008 * Math.cos(t * 53)
      state.rotation += 1.2 * Math.sin(t * 47)
      break
    case 'rotate': state.rotation += round * 360; break
    case 'blink': state.opacity *= 0.5 + 0.5 * Math.cos(t * Math.PI * 2); break
    case 'heartbeat': state.scale *= 1 + 0.16 * beat(0.12) + 0.1 * beat(0.34); break
  }
}

type Moving = { durationMs: number; transform: Transform; keyframes: readonly Keyframe[]; enter: Anim; exit: Anim; enterMs?: number; exitMs?: number; loop?: Loop }

/** How long the item takes to be all there. */
export const enterMsOf = (item: Pick<Moving, 'durationMs' | 'enter' | 'enterMs'>, chars = 0) =>
  item.enterMs !== undefined ? Math.min(item.enterMs, item.durationMs * 0.6)
    : item.enter === 'typewriter' ? typewriterMs(item.durationMs, chars) : animMs(item.durationMs)

/** Keyframes first, then the loop, the way in and the way out. */
export function itemState(
  item: Moving,
  localMs: number,
  chars = 0,
): Animated {
  const state: Animated = { ...keyframed(item.transform, item.keyframes, localMs), reveal: 1 }
  const enterMs = enterMsOf(item, chars)
  const exitMs = enterMsOf({ durationMs: item.durationMs, enter: item.exit, enterMs: item.exitMs }, chars)
  if (item.loop) repeat(state, item.loop, Math.max(0, localMs) / 1000)
  if (enterMs > 0) apply(state, item.enter, localMs / enterMs, false)
  if (exitMs > 0) apply(state, item.exit, (item.durationMs - localMs) / exitMs, true)
  return state
}
