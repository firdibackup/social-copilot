/**
 * The soft shade behind words with a soft box (`soft.ts`): one gradient down the frame, over the picture and
 * under every letter. Shades that meet merge, never darker than the strongest, so the photo keeps its life outside
 * the words.
 */
import { textUnit, type TextItem, type VideoDoc } from '../doc'
import { clamp, keyframed } from './anim'
import { captionLayout, captionPages } from './captions'
import type { Layered } from './layout'
import { isSoft } from './soft'
import type { Sources } from './sources'
import { inkOf } from './text'

/** A shade comes and goes over this long, around the words it is for, so it never blinks between two of them. */
const RAMP_MS = 250
/** Subtitle pages closer than this share one shade. */
const BRIDGE_MS = 800
/** Shares of the height: full strength a little past the words, then a long fade. */
const PAD = 0.015
const FADE = 0.13
/** A shade this near the top or bottom edge runs into it: no strip of bright picture is left beyond the words. */
const TO_EDGE = 0.2
/** Steps of the gradient; `PAD` is wider than one step, so the letters always get the full strength. */
const STEPS = 100

/** A stretch of the height to darken, in px. */
interface Band { top: number; bottom: number; alpha: number; color: string }

/** 1 from `from` to `to`, ramping to 0 over `RAMP_MS` on both sides. */
const presence = (atMs: number, from: number, to: number) => clamp(1 - Math.max(from - atMs, atMs - to, 0) / RAMP_MS, 0, 1)

function textBand(ctx: CanvasRenderingContext2D, item: TextItem, atMs: number, sources: Pick<Sources, 'fontFamily'>, W: number, H: number): Band | null {
  const box = item.style.box
  if (!box || !isSoft(box) || !item.text.trim()) return null
  const weight = presence(atMs, item.startMs, item.startMs + item.durationMs)
  if (!weight) return null
  // Where the text rests: the shade does not slide or pop with it.
  const state = keyframed(item.transform, item.keyframes, clamp(atMs - item.startMs, 0, item.durationMs))
  const alpha = box.opacity * weight * clamp(state.opacity, 0, 1)
  if (alpha <= 0 || state.scale <= 0) return null
  const ink = inkOf(ctx, item, sources, W, H)
  const angle = (state.rotation * Math.PI) / 180
  const half = ((Math.abs(Math.sin(angle)) * ink.width + Math.abs(Math.cos(angle)) * ink.height) * state.scale) / 2
  return { top: state.y * H - half, bottom: state.y * H + half, alpha, color: box.color }
}

/** One steady shade where the subtitles stand, at least two lines tall so it does not jump from page to page. */
function captionBand(ctx: CanvasRenderingContext2D, doc: VideoDoc, atMs: number, sources: Pick<Sources, 'fontFamily'>, W: number, H: number): Band | null {
  const { captions } = doc
  const box = captions.style.box
  if (!captions.on || !box || !isSoft(box)) return null
  const spans: { from: number; to: number }[] = []
  for (const page of captionPages(captions.words, captions.wordsPerView)) {
    const last = spans.at(-1)
    if (last && page.startMs - last.to < BRIDGE_MS) last.to = page.endMs
    else spans.push({ from: page.startMs, to: page.endMs })
  }
  const weight = spans.reduce((most, span) => Math.max(most, presence(atMs, span.from, span.to)), 0)
  if (!weight) return null
  const line = captions.style.size * textUnit(W, H) * captions.style.lineHeight
  const height = Math.max(2 * line, captionLayout(ctx, captions, atMs, sources, W, H)?.height ?? 0)
  const top = clamp(captions.y * H - height / 2, 0, Math.max(0, H - height))
  return { top, bottom: top + height, alpha: box.opacity * weight, color: box.color }
}

const rgba = (color: string, alpha: number) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))
  return `rgba(${r},${g},${b},${alpha.toFixed(4)})`
}
const smooth = (t: number) => t * t * (3 - 2 * t)

export function drawScrim(ctx: CanvasRenderingContext2D, doc: VideoDoc, texts: Layered, atMs: number, sources: Pick<Sources, 'fontFamily'>, W: number, H: number): void {
  const bands = [...texts.under, ...texts.credits].map((item) => textBand(ctx, item, atMs, sources, W, H))
    .concat(captionBand(ctx, doc, atMs, sources, W, H))
    .filter((band): band is Band => band !== null)
    .map((band) => ({ ...band, top: band.top < TO_EDGE * H ? 0 : band.top, bottom: band.bottom > (1 - TO_EDGE) * H ? H : band.bottom }))
  const pad = PAD * H
  const fade = FADE * H
  for (const color of new Set(bands.map((band) => band.color))) {
    const own = bands.filter((band) => band.color === color)
    const strongest = Math.max(...own.map((band) => band.alpha))
    const gradient = ctx.createLinearGradient(0, 0, 0, H)
    for (let step = 0; step <= STEPS; step++) {
      const y = (step / STEPS) * H
      // Two fades that meet fill each other in, up to the stronger shade, so no bright stripe stays between them.
      const alpha = Math.min(strongest, own.reduce((sum, band) => {
        const away = Math.max(band.top - pad - y, y - band.bottom - pad, 0)
        return away >= fade ? sum : sum + band.alpha * smooth(1 - away / fade)
      }, 0))
      gradient.addColorStop(step / STEPS, rgba(color, alpha))
    }
    ctx.save()
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }
}
