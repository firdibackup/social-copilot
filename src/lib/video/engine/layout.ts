/**
 * Where texts sit in each shape of video: one rule for the preview and the render. A credit is always readable, and
 * the other texts get out of its way, of the subtitles' and of each other's.
 *
 * The project is never changed by this, so going from shape to shape and back gives the same video: the rule only
 * answers how far down each text is drawn, and how much smaller. A text the owner moved (`pinned`) stays put.
 */
import { isCreditOf } from '../defaults'
import { VIDEO_SIZES, type TextItem, type VideoDoc, type VideoRatio } from '../doc'
import { captionLayout, captionPages } from './captions'
import type { Sources } from './sources'
import { inkOf } from './text'

type Fonts = Pick<Sources, 'fontFamily'> & { epoch?: number }

/** `dy` is a fraction of the height; `fit` scales the letters, outline and corners. */
export interface Placement { dy: number; fit: number }

/** A stretch of the picture, in fractions of the frame, and when something is there. */
interface Area { left: number; right: number; top: number; bottom: number; from: number; to: number }

/** Texts that only meet while one scene hands over to the next are not in each other's way. */
const TOGETHER_MS = 300
const GAP = 0.012
const EDGE = 0.01
/** A text the shape makes taller than this, and than it is in 9:16, is shrunk. */
const TALLEST = 0.34
const SMALLEST = 0.45

export const isCredit = (doc: Pick<VideoDoc, 'clips'>, item: Pick<TextItem, 'text'>) =>
  /^(Ilustrasi\b|Foto: |Video: )/.test(item.text) || doc.clips.some((clip) => isCreditOf(item.text, clip.credit))

export function placed(item: TextItem, { dy, fit }: Placement = { dy: 0, fit: 1 }): TextItem {
  if (!dy && fit === 1) return item
  const { style } = item
  return {
    ...item,
    transform: { ...item.transform, y: item.transform.y + dy },
    keyframes: item.keyframes.map((frame) => (frame.y === undefined ? frame : { ...frame, y: frame.y + dy })),
    style: fit === 1 ? style : {
      ...style,
      size: style.size * fit,
      stroke: style.stroke && { ...style.stroke, width: style.stroke.width * fit },
      box: style.box && { ...style.box, radius: style.box.radius * fit },
    },
  }
}

function areaOf(ctx: CanvasRenderingContext2D, item: TextItem, fonts: Fonts, ratio: VideoRatio): Area {
  const { width: W, height: H } = VIDEO_SIZES[ratio]
  const ink = inkOf(ctx, item, fonts, W, H)
  const { x, y, scale } = item.transform
  const middle = x * W + ((ink.left + ink.right) / 2 - ink.block.width / 2) * scale
  const half = (ink.width * scale) / 2
  const tall = (ink.height * scale) / 2 / H
  return { left: (middle - half) / W, right: (middle + half) / W, top: y - tall, bottom: y + tall, from: item.startMs, to: item.startMs + item.durationMs }
}

/** Where the subtitles stand, page by page. */
function captionAreas(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts, ratio: VideoRatio): Area[] {
  const { width: W, height: H } = VIDEO_SIZES[ratio]
  if (!doc.captions.on) return []
  return captionPages(doc.captions.words, doc.captions.wordsPerView).flatMap((page) => {
    const layout = captionLayout(ctx, doc.captions, page.startMs, fonts, W, H)
    if (!layout) return []
    const half = (layout.widest + layout.size * 0.7) / 2 / W
    const pad = layout.size * 0.18
    return [{ left: 0.5 - half, right: 0.5 + half, top: (layout.top - pad) / H, bottom: (layout.top + layout.height + pad) / H, from: page.startMs, to: page.endMs }]
  })
}

const sameTime = (a: Area, b: Area) => Math.min(a.to, b.to) - Math.max(a.from, b.from) >= TOGETHER_MS
const covers = (a: Area, b: Area) => sameTime(a, b) && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

/** The top nearest to where the area is that keeps it in the frame and off every blocker. */
function freeTop(area: Area, blockers: readonly Area[]): number | null {
  const height = area.bottom - area.top
  const fits = (top: number) => top >= EDGE && top + height <= 1 - EDGE
    && blockers.every((other) => !covers({ ...area, top, bottom: top + height }, other))
  const tries = [Math.min(Math.max(area.top, EDGE), 1 - EDGE - height), ...blockers.flatMap((other) => [other.bottom + GAP, other.top - GAP - height])]
  return tries.filter(fits).sort((a, b) => Math.abs(a - area.top) - Math.abs(b - area.top))[0] ?? null
}

/** How each text of the project is placed in its shape; a text that is missing stays as it was made. */
export function placeTexts(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts): ReadonlyMap<string, Placement> {
  const result = new Map<string, Placement>()
  const shown = doc.texts.filter((item) => item.text.trim())
  const stays = (item: TextItem) => item.pinned || item.keyframes.length > 0
  const obstacles = [
    ...captionAreas(ctx, doc, fonts, doc.ratio).map((area) => ({ area, credit: false })),
    ...shown.filter(stays).map((item) => ({ area: areaOf(ctx, item, fonts, doc.ratio), credit: isCredit(doc, item) })),
  ]
  // Credits first, then from the top down.
  const moving = shown.filter((item) => !stays(item))
    .map((item) => ({ item, credit: isCredit(doc, item) }))
    .sort((a, b) => Number(b.credit) - Number(a.credit) || a.item.transform.y - b.item.transform.y)

  for (const { item, credit } of moving) {
    let now = areaOf(ctx, item, fonts, doc.ratio)
    let fit = 1
    const shrink = () => {
      fit *= 0.92
      now = areaOf(ctx, placed(item, { dy: 0, fit }), fonts, doc.ratio)
    }
    if (!credit) {
      const tall = areaOf(ctx, item, fonts, '9:16')
      const most = Math.max(TALLEST, tall.bottom - tall.top)
      while (now.bottom - now.top > most && fit > SMALLEST) shrink()
    }
    // A credit gives way only to another credit.
    const blockers = obstacles.filter((other) => !credit || other.credit).map((other) => other.area)
    let top = freeTop(now, blockers)
    while (top === null && !credit && fit > SMALLEST) {
      shrink()
      top = freeTop(now, blockers)
    }
    // With no room anywhere it stays in the frame; a credit is drawn over it all the same.
    top ??= Math.max(EDGE, Math.min(now.top, 1 - EDGE - (now.bottom - now.top)))
    // Only what really has to move does: a text that was fine keeps its exact place.
    const out = now.top < 0 || now.bottom > 1
    const dy = out || blockers.some((other) => covers(now, other)) ? top - now.top : 0
    if (dy || fit !== 1) result.set(item.id, { dy, fit })
    obstacles.push({ area: { ...now, top: now.top + dy, bottom: now.bottom + dy }, credit })
  }
  return result
}

/** The texts as they are drawn: under the subtitles, and the credits over everything. */
export interface Layered { under: TextItem[]; credits: TextItem[] }

const made = new WeakMap<VideoDoc, { epoch: number; fontFamily: Fonts['fontFamily']; texts: Layered }>()

/** Kept per project, but only for a caller that says when its fonts change. */
export function layered(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts): Layered {
  const kept = made.get(doc)
  if (kept && kept.epoch === fonts.epoch && kept.fontFamily === fonts.fontFamily) return kept.texts
  const places = placeTexts(ctx, doc, fonts)
  const texts: Layered = { under: [], credits: [] }
  for (const item of doc.texts) (isCredit(doc, item) ? texts.credits : texts.under).push(placed(item, places.get(item.id)))
  if (fonts.epoch !== undefined) made.set(doc, { epoch: fonts.epoch, fontFamily: fonts.fontFamily, texts })
  return texts
}

/** Whether a text stands on the subtitles while they show. */
export function onCaptions(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts, item: TextItem): boolean {
  const area = areaOf(ctx, item, fonts, doc.ratio)
  return captionAreas(ctx, doc, fonts, doc.ratio).some((caption) => covers(area, caption))
}

/** The height nearest to the one asked for where a new text stands on no subtitle, credit or other text. */
export function roomFor(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts, item: TextItem): number {
  const area = areaOf(ctx, item, fonts, doc.ratio)
  const captions = captionAreas(ctx, doc, fonts, doc.ratio)
  const texts = layered(ctx, doc, fonts)
  const others = [...texts.under, ...texts.credits].filter((one) => one.id !== item.id && one.text.trim()).map((one) => areaOf(ctx, one, fonts, doc.ratio))
  // Where there is no room clear of everything, clear of the subtitles is what matters most.
  const top = freeTop(area, [...captions, ...others]) ?? freeTop(area, captions)
  return top === null ? item.transform.y : item.transform.y + (top - area.top)
}

/** The named texts put down where they are seen now, to stay there: what the owner's first move of one does. */
export function pinTexts(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts, ids: ReadonlySet<string>): VideoDoc {
  if (!doc.texts.some((item) => ids.has(item.id) && !item.pinned)) return doc
  const places = placeTexts(ctx, doc, fonts)
  return { ...doc, texts: doc.texts.map((item) => (ids.has(item.id) && !item.pinned ? { ...placed(item, places.get(item.id)), pinned: true } : item)) }
}
