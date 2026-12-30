/** Every transition of the contract, drawn from two full frames: the clip going out and the clip coming in. */
import type { Clip } from '../doc'
import { clamp, ease, lerp } from './anim'
import type { Scratch, Sources } from './sources'
import { MORE_TRANSITIONS, type MoreTransition } from './fx/catalogue'
import { drawMoreTransition } from './fx/transitions'
import { supportsFilter } from './look'

/** A steady pseudo-random 0..1, the same in the browser and on the server. */
const noise = (a: number, b: number) => {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return value - Math.floor(value)
}

/** The frame out of focus, `amount` from 0 (sharp) to 1, drawn over `ctx` with `alpha`. */
function soft(ctx: CanvasRenderingContext2D, sources: Sources, frame: Scratch, amount: number, alpha: number, W: number, H: number) {
  ctx.globalAlpha = alpha
  ctx.drawImage(frame.canvas, 0, 0, W, H)
  if (amount <= 0.01) return
  // Blurred at a quarter of the size, where it costs little, and then only enlarged: no blocks.
  const small = sources.scratch('transition:small', Math.ceil(W / 4), Math.ceil(H / 4))
  const blurred = sources.scratch('transition:soft', small.width, small.height)
  small.ctx.drawImage(frame.canvas, 0, 0, small.width, small.height)
  const radius = amount * small.width * 0.03
  // Drawn past its edges, so the blur brings no see-through border in.
  const past = radius * 2
  const out = blurred.ctx
  out.save()
  out.clearRect(0, 0, blurred.width, blurred.height)
  if (supportsFilter(out)) {
    out.filter = `blur(${radius.toFixed(2)}px)`
    out.drawImage(small.canvas, -past, -past, blurred.width + past * 2, blurred.height + past * 2)
  } else {
    // A browser without filters: the average of copies set around the picture.
    const rings = [[0, 0], ...[0.6, 1.4].flatMap((far) => Array.from({ length: 8 }, (_, i) => [far * Math.cos((i * Math.PI) / 4), far * Math.sin((i * Math.PI) / 4)]))]
    rings.forEach(([x, y], i) => {
      out.globalAlpha = 1 / (i + 1)
      out.drawImage(small.canvas, x * radius - past, y * radius - past, blurred.width + past * 2, blurred.height + past * 2)
    })
  }
  out.restore()
  // Fades in over the sharp frame at first, so the step down in size never shows as a jump.
  ctx.globalAlpha = alpha * Math.min(1, amount * 5)
  ctx.drawImage(blurred.canvas, 0, 0, W, H)
}

/** The share of the frame under which a picture beside a moving edge reads as a line, not as a picture. */
const SLIVER = 0.08
/** The transitions whose edge crosses the frame. */
const EDGED: readonly Clip['transition']['kind'][] = ['slideLeft', 'slideRight', 'slideUp', 'slideDown', 'pushLeft', 'pushUp', 'wipeLeft', 'wipeUp']

export function drawTransition(
  ctx: CanvasRenderingContext2D, { kind, noSliver }: Clip['transition'], progress: number, from: Scratch, to: Scratch,
  sources: Sources, atMs: number, W: number, H: number,
): void {
  const eased = ease('inOut', progress)
  const p = noSliver && EDGED.includes(kind) ? (eased < SLIVER ? 0 : eased > 1 - SLIVER ? 1 : eased) : eased
  const A = from.canvas
  const B = to.canvas
  const at = (image: CanvasImageSource, x = 0, y = 0) => ctx.drawImage(image, x, y, W, H)
  const centred = (image: CanvasImageSource, scale: number, rotation = 0) => {
    ctx.save()
    ctx.translate(W / 2, H / 2)
    ctx.rotate(rotation)
    ctx.scale(scale, scale)
    ctx.drawImage(image, -W / 2, -H / 2, W, H)
    ctx.restore()
  }
  if ((MORE_TRANSITIONS as readonly string[]).includes(kind)) {
    // Without WebGL the pictures dissolve into each other.
    if (!drawMoreTransition(ctx, kind as MoreTransition, progress, from, to, sources, atMs / 1000, W, H)) drawTransition(ctx, { kind: 'fade', durationMs: 0 }, progress, from, to, sources, atMs, W, H)
    return
  }
  ctx.save()
  switch (kind) {
    case 'none': at(B); break
    case 'fade':
      at(A)
      ctx.globalAlpha = p
      at(B)
      break
    case 'fadeBlack':
    case 'fadeWhite':
      at(progress < 0.5 ? A : B)
      ctx.globalAlpha = 1 - Math.abs(progress * 2 - 1)
      ctx.fillStyle = kind === 'fadeBlack' ? '#000000' : '#ffffff'
      ctx.fillRect(0, 0, W, H)
      break
    // The new clip slides over the old one; the name is the direction it travels.
    case 'slideLeft': at(A); at(B, W * (1 - p), 0); break
    case 'slideRight': at(A); at(B, -W * (1 - p), 0); break
    case 'slideUp': at(A); at(B, 0, H * (1 - p)); break
    case 'slideDown': at(A); at(B, 0, -H * (1 - p)); break
    // Both move together.
    case 'pushLeft': at(A, -W * p, 0); at(B, W * (1 - p), 0); break
    case 'pushUp': at(A, 0, -H * p); at(B, 0, H * (1 - p)); break
    case 'wipeLeft':
      at(A)
      ctx.beginPath()
      ctx.rect(W * (1 - p), 0, W * p, H)
      ctx.clip()
      at(B)
      break
    case 'wipeUp':
      at(A)
      ctx.beginPath()
      ctx.rect(0, H * (1 - p), W, H * p)
      ctx.clip()
      at(B)
      break
    case 'circle':
      at(A)
      ctx.beginPath()
      ctx.arc(W / 2, H / 2, (Math.hypot(W, H) / 2) * p, 0, Math.PI * 2)
      ctx.clip()
      at(B)
      break
    case 'zoom':
      centred(A, 1 + 0.45 * p)
      ctx.globalAlpha = p
      centred(B, lerp(1.3, 1, p))
      break
    case 'spin':
      ctx.fillStyle = '#000000'
      ctx.fillRect(0, 0, W, H)
      if (p < 0.5) centred(A, 1 - p, p * Math.PI)
      else centred(B, p, -(1 - p) * Math.PI)
      break
    case 'blur': {
      const amount = 1 - Math.abs(progress * 2 - 1)
      // One picture hands over to the other while both are furthest out of focus.
      const over = clamp((progress - 0.35) / 0.3, 0, 1)
      if (over < 1) soft(ctx, sources, from, amount, 1, W, H)
      if (over > 0) soft(ctx, sources, to, amount, over, W, H)
      break
    }
    case 'glitch': {
      const strength = 1 - Math.abs(progress * 2 - 1)
      const [shown, other] = progress < 0.5 ? [A, B] : [B, A]
      at(shown)
      // Changes 15 times a second.
      const step = Math.floor(atMs / (1000 / 15))
      const slices = 14
      for (let i = 0; i < slices; i++) {
        if (noise(step, i) > 0.35 + strength * 0.4) continue
        const y = Math.floor((H * i) / slices)
        const height = Math.ceil(H / slices)
        const shift = (noise(i, step) - 0.5) * W * 0.3 * strength
        const source = noise(step + 3, i) < 0.35 ? other : shown
        ctx.drawImage(source, 0, y, W, Math.min(height, H - y), shift, y, W, Math.min(height, H - y))
      }
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = 0.25 * strength
      at(shown, W * 0.025 * strength, 0)
      break
    }
  }
  ctx.restore()
}
