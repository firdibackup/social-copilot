/** Every transition of the contract, drawn from two full frames: the clip going out and the clip coming in. */
import type { Transition } from '../doc'
import { ease, lerp } from './anim'
import type { Scratch, Sources } from './sources'
import { supportsFilter } from './look'

/** A steady pseudo-random 0..1, the same in the browser and on the server. */
const noise = (a: number, b: number) => {
  const value = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return value - Math.floor(value)
}

/** A soft version of a frame, by drawing it very small and back up again. */
function soft(ctx: CanvasRenderingContext2D, sources: Sources, frame: Scratch, amount: number, W: number, H: number) {
  if (amount <= 0.01) {
    ctx.drawImage(frame.canvas, 0, 0, W, H)
    return
  }
  const shrink = 1 + amount * 15
  const mid = sources.scratch('transition:mid', W / 4, H / 4)
  mid.ctx.drawImage(frame.canvas, 0, 0, mid.width, mid.height)
  const w = Math.max(8, Math.round(W / 4 / Math.max(1, shrink / 2)))
  const h = Math.max(8, Math.round(H / 4 / Math.max(1, shrink / 2)))
  const small = sources.scratch('transition:small', Math.ceil(W / 8), Math.ceil(H / 8))
  const sw = Math.min(small.width, w)
  const sh = Math.min(small.height, h)
  small.ctx.save()
  if (supportsFilter(small.ctx)) small.ctx.filter = `blur(${(amount * 1.6).toFixed(2)}px)`
  small.ctx.clearRect(0, 0, small.width, small.height)
  small.ctx.drawImage(mid.canvas, 0, 0, sw, sh)
  small.ctx.restore()
  ctx.drawImage(small.canvas, 0, 0, sw, sh, 0, 0, W, H)
}

export function drawTransition(
  ctx: CanvasRenderingContext2D, kind: Transition, progress: number, from: Scratch, to: Scratch,
  sources: Sources, atMs: number, W: number, H: number,
): void {
  const p = ease('inOut', progress)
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
      soft(ctx, sources, progress < 0.5 ? from : to, amount, W, H)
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
