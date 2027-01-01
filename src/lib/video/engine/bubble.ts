/** Speech bubbles behind a text. Their proportions follow CanCut 0.5.2 (MIT, see fx/LICENSE-CANCUT.txt). */
import type { Bubble } from '../doc'

const TAU = Math.PI * 2
const between = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Half the width and height of the body around letters `width` by `height`, and how far its tail hangs below it. */
export function bubbleSize(shape: Bubble, width: number, height: number, em: number): { a: number; b: number; foot: number } {
  const a = width / 2
  const b = height / 2
  const foot = shape === 'shout' || shape === 'note' || shape === 'tag' ? 0 : em * 0.62
  switch (shape) {
    case 'round': case 'whisper': return { a: a + em * 0.55, b: b + em * 0.3, foot }
    case 'square': return { a: a + em * 0.4, b: b + em * 0.26, foot }
    // Round ones are wide enough for the corners of the lettering.
    case 'oval': return { a: a * 1.3 + em * 0.25, b: b * 1.36 + em * 0.1, foot }
    case 'think': return { a: a * 1.36 + em * 0.45, b: b * 1.45 + em * 0.3, foot }
    case 'shout': return { a: a * 1.55 + em * 0.7, b: b * 1.7 + em * 0.55, foot }
    case 'note': return { a: a + em * 0.5, b: b + em * 0.45, foot }
    case 'tag': return { a: a + em * 0.95, b: b + em * 0.22, foot }
  }
}

/** The outline as one closed line around the origin, with its tail in it. */
function trace(ctx: CanvasRenderingContext2D, shape: Bubble, a: number, b: number, foot: number, em: number): void {
  const tipX = -a * 0.42 - em * 0.35
  const tipY = b + foot
  // Where the tail leaves a straight bottom edge.
  const share = (b * 0.3) / (b * 0.3 + foot)
  const rootX = -a * 0.42 - em * 0.35 * share
  const root = em * 0.3 * (1 - share)
  const box = (radius: number) => {
    const r = Math.min(radius, a, b)
    ctx.moveTo(-a + r, -b)
    ctx.arcTo(a, -b, a, b, r)
    ctx.arcTo(a, b, -a, b, r)
    ctx.lineTo(Math.max(rootX + root, -a + r), b)
    ctx.lineTo(tipX, tipY)
    ctx.lineTo(Math.max(rootX - root, -a + r * 0.6), b)
    ctx.arcTo(-a, b, -a, -b, r)
    ctx.arcTo(-a, -b, a, -b, r)
    ctx.closePath()
  }
  const around = (steps: number, reach: (angle: number) => number, from = 0, to = TAU) => {
    for (let i = 0; i <= steps; i++) {
      const angle = from + ((to - from) * i) / steps
      const k = reach(angle)
      if (i || from) ctx.lineTo(a * k * Math.cos(angle), b * k * Math.sin(angle))
      else ctx.moveTo(a * k * Math.cos(angle), b * k * Math.sin(angle))
    }
  }
  const dot = (x: number, y: number, r: number) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, TAU); ctx.closePath() }

  ctx.beginPath()
  switch (shape) {
    case 'round': case 'whisper': return box(Math.min(b, em * 0.75))
    case 'square': return box(em * 0.1)
    case 'oval': {
      const at = (x: number) => Math.acos(between(x / a, -1, 1))
      around(48, () => 1, 0, at(rootX + em * 0.2))
      ctx.lineTo(tipX, tipY)
      around(48, () => 1, at(rootX - em * 0.2), TAU)
      return ctx.closePath()
    }
    case 'think': {
      const lobes = between(Math.round((a + b) / (em * 0.55)), 7, 26)
      around(lobes * 12, (angle) => 0.9 + 0.1 * Math.abs(Math.sin((angle * lobes) / 2)))
      ctx.closePath()
      dot(-a * 0.5, b + em * 0.12, em * 0.2)
      return dot(-a * 0.5 - em * 0.36, b + em * 0.44, em * 0.12)
    }
    case 'shout': {
      const spikes = between(Math.round((a + b) / (em * 0.7)), 9, 24)
      around(spikes * 2, (angle) => 0.74 + 0.26 * (1 - Math.abs(((((angle / TAU) * spikes) % 1) * 2) - 1)))
      return ctx.closePath()
    }
    case 'note': {
      const fold = em * 0.5
      ctx.moveTo(-a, -b)
      ctx.lineTo(a, -b)
      ctx.lineTo(a, b - fold)
      ctx.lineTo(a - fold, b)
      ctx.lineTo(-a, b)
      return ctx.closePath()
    }
    case 'tag': {
      const r = em * 0.1
      ctx.moveTo(-a, 0)
      ctx.lineTo(-a + b * 0.62, -b)
      ctx.arcTo(a, -b, a, b, r)
      ctx.arcTo(a, b, -a, b, r)
      ctx.lineTo(-a + b * 0.62, b)
      ctx.closePath()
      return dot(-a + em * 0.55, 0, em * 0.11)
    }
  }
}

/** Around letters `width` by `height` whose middle is the origin. */
export function drawBubble(ctx: CanvasRenderingContext2D, shape: Bubble, width: number, height: number, em: number, fill: string, edge: string | null): void {
  const { a, b, foot } = bubbleSize(shape, width, height, em)
  const line = edge ?? `#${[1, 3, 5].map((at) => Math.round(parseInt(fill.slice(at, at + 2), 16) * 0.72).toString(16).padStart(2, '0')).join('')}`
  ctx.save()
  trace(ctx, shape, a, b, foot, em)
  ctx.fillStyle = fill
  ctx.fill('evenodd')
  ctx.clip('evenodd')
  ctx.strokeStyle = line
  ctx.lineWidth = em * 0.09
  if (shape === 'whisper') ctx.setLineDash([em * 0.5, em * 0.36])
  ctx.stroke()
  if (shape === 'note') {
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.moveTo(a, b - em * 0.5)
    ctx.lineTo(a - em * 0.5, b)
    ctx.lineTo(a - em * 0.5, b - em * 0.5)
    ctx.closePath()
    ctx.fillStyle = line
    ctx.fill()
  }
  ctx.restore()
}
