/**
 * Where texts sit in each shape of video: one rule for the preview and the render. A credit is always readable, and
 * the other texts get out of its way, of the subtitles' and of each other's.
 *
 * The project is never changed by this, so going from shape to shape and back gives the same video: the rule only
 * answers how far down each text is drawn, and how much smaller. A text the owner moved (`pinned`) stays put.
 *
 * A card (layers marked `card`) is one design made for 9:16. In another shape it is not taken apart. Its words
 * and panels go together over the subtitles, and the round ornaments at its foot go together under them, each
 * smaller where that is needed, so circles stay round and arrows stay whole.
 */
import { isCreditOf } from '../defaults'
import { VIDEO_SIZES, type Keyframe, type Overlay, type TextItem, type VideoDoc, type VideoRatio } from '../doc'
import { clipSpans } from '../timeline'
import { captionLayout, captionPages } from './captions'
import { supersBox, supersPhrases } from './supers'
import { isSoft } from './soft'
import type { Sources } from './sources'
import { CREDIT_LINE, inkOf } from './text'

type Fonts = Pick<Sources, 'fontFamily'> & { epoch?: number }

/** Where a card's 9:16 design lands in another shape: `scale` of its size, its top left corner at `x`, `y` pixels. */
export interface View { scale: number; x: number; y: number; W: number; H: number }

/** `dy` is a fraction of the height; `fit` scales the letters, outline and corners. A card's text has a `view`. */
export interface Placement { dy: number; fit: number; view?: View }

/** A stretch of the picture, in fractions of the frame, and when something is there. */
interface Area { left: number; right: number; top: number; bottom: number; from: number; to: number }

/** Texts that only meet while one scene hands over to the next are not in each other's way. */
const TOGETHER_MS = 300
const GAP = 0.012
/** More room above and below a credit on a soft shade, so no title sits against it. */
const CREDIT_AIR = 0.02
const EDGE = 0.01
/** A text the shape makes taller than this, and than it is in 9:16, is shrunk. */
const TALLEST = 0.34
const SMALLEST = 0.45
/** No text is taller than this share of the frame: it shrinks until it is not, or is as small as can be read. */
const MOST = 0.9
/** The smallest letters that can still be read on a phone, as a share of `textUnit`: 32 px at 1080. */
const READABLE = 0.03
/** The shape cards are designed for. */
const DESIGN = VIDEO_SIZES['9:16']
/** Kept free above and below a card, and at its sides, in another shape. */
const CARD_EDGE = 0.035
const CARD_SIDE = 0.05
/** How far down a card may reach where there are no subtitles. */
const CARD_FLOOR = 0.78
/** Where the ornaments of a card begin in its design, under its subtitles; a round shape centred below FOOT is one. */
const FOOT_TOP = 0.645
const FOOT = 0.6
const FOOT_SMALLEST = 0.3

export const isCredit = (doc: Pick<VideoDoc, 'clips'>, item: Pick<TextItem, 'text'>) =>
  CREDIT_LINE.test(item.text) || doc.clips.some((clip) => isCreditOf(item.text, clip.credit))

const across = ({ x, scale, W }: View, at: number) => (x + at * DESIGN.width * scale) / W
const down = ({ y, scale, H }: View, at: number) => (y + at * DESIGN.height * scale) / H

const moved = (frames: Keyframe[], x: (at: number) => number, y: (at: number) => number) =>
  frames.map((frame) => ({ ...frame, ...(frame.x !== undefined && { x: x(frame.x) }), ...(frame.y !== undefined && { y: y(frame.y) }) }))

function scaled(style: TextItem['style'], fit: number): TextItem['style'] {
  if (fit === 1) return style
  return {
    ...style,
    size: style.size * fit,
    stroke: style.stroke && { ...style.stroke, width: style.stroke.width * fit },
    // A soft shade is told by its radius, which therefore never scales.
    box: style.box && { ...style.box, radius: isSoft(style.box) ? style.box.radius : style.box.radius * fit },
  }
}

export function placed(item: TextItem, { dy, fit, view }: Placement = { dy: 0, fit: 1 }): TextItem {
  if (view) {
    const x = (at: number) => across(view, at)
    const y = (at: number) => down(view, at)
    return {
      ...item,
      transform: { ...item.transform, x: x(item.transform.x), y: y(item.transform.y) },
      keyframes: moved(item.keyframes, x, y),
      width: (item.width * DESIGN.width * view.scale) / view.W,
      style: scaled(item.style, view.scale),
    }
  }
  if (!dy && fit === 1) return item
  return {
    ...item,
    transform: { ...item.transform, y: item.transform.y + dy },
    keyframes: moved(item.keyframes, (at) => at, (at) => at + dy),
    style: scaled(item.style, fit),
  }
}

/**
 * A shape of a card. A round one is scaled evenly. A plain rectangle keeps its share of the width, and one that ran
 * out of the design at the top or bottom runs out of this frame too: panels still reach the edges.
 */
function shapeIn(item: Overlay, view: View): Overlay {
  const round = item.radius > 0
  const x = (at: number) => (round ? across(view, at) : at)
  const grow = (DESIGN.width * view.scale) / view.W
  const tall = (item.height * DESIGN.height * view.scale) / view.H
  const middle = down(view, item.transform.y)
  let top = middle - tall / 2
  let bottom = middle + tall / 2
  if (!round && item.transform.rotation === 0) {
    if (item.transform.y - item.height / 2 <= 0) top = Math.min(top, 0)
    if (item.transform.y + item.height / 2 >= 1) bottom = Math.max(bottom, 1)
  }
  const shift = (top + bottom) / 2 - middle
  const y = (at: number) => down(view, at) + shift
  return {
    ...item,
    transform: { ...item.transform, x: x(item.transform.x), y: y(item.transform.y) },
    keyframes: moved(item.keyframes, x, y),
    width: round ? item.width * grow : item.width,
    height: bottom - top,
    radius: item.radius * grow,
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
  if (doc.captions.look) return supersPhrases(doc.captions).map((phrase) => {
    const box = supersBox(ctx, doc.captions, phrase, fonts, W, H)
    return { left: box.left / W, right: box.right / W, top: box.top / H, bottom: box.bottom / H, from: phrase.startMs, to: phrase.endMs }
  })
  return captionPages(doc.captions.words, doc.captions.wordsPerView).flatMap((page) => {
    const layout = captionLayout(ctx, doc.captions, page.startMs, fonts, W, H)
    if (!layout) return []
    const half = (layout.widest + layout.size * 0.7) / 2 / W
    const pad = layout.size * 0.18
    return [{ left: 0.5 - half, right: 0.5 + half, top: (layout.top - pad) / H, bottom: (layout.top + layout.height + pad) / H, from: page.startMs, to: page.endMs }]
  })
}

/** The top that keeps the area in the frame; one too tall for that is centred, and warned about. */
function intoFrame({ top, bottom }: Area): number {
  const height = bottom - top
  return height > 1 - 2 * EDGE ? (1 - height) / 2 : Math.min(Math.max(top, EDGE), 1 - EDGE - height)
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

/** How much a text has to shrink to fit the frame. Its words are never cut. */
function fitToFrame(ctx: CanvasRenderingContext2D, item: TextItem, fonts: Fonts, ratio: VideoRatio): number {
  const floor = Math.min(1, READABLE / item.style.size)
  let fit = 1
  let area = areaOf(ctx, item, fonts, ratio)
  while (area.bottom - area.top > MOST && fit > floor) {
    fit = Math.max(floor, fit * 0.92)
    area = areaOf(ctx, placed(item, { dy: 0, fit }), fonts, ratio)
  }
  return fit
}

/** One card as it lands in this shape: where each of its layers goes, and the texts above it, which go to the top. */
interface Card { views: Map<string, View>; above: Map<string, number> }

const stays = (item: TextItem) => item.pinned || item.card || item.keyframes.length > 0

/**
 * The round ornaments at the foot of a card, kept on the foot of the frame. Those that overlap stay one piece, so
 * the two arms of an arrow never part, and each piece stays under the words it stood under.
 */
function footViews(shapes: readonly Overlay[], words: View, room: number): [string, View][] {
  const { W, H } = words
  const scale = Math.min(1, Math.max(FOOT_SMALLEST, room / ((1 - FOOT_TOP) * DESIGN.height)))
  const pieces: { ids: string[]; left: number; right: number }[] = []
  const spread = shapes.map((item) => {
    const turn = (item.transform.rotation * Math.PI) / 180
    const half = ((Math.abs(Math.cos(turn)) * item.width * DESIGN.width + Math.abs(Math.sin(turn)) * item.height * DESIGN.height) * item.transform.scale) / 2
    const middle = item.transform.x * DESIGN.width
    return { id: item.id, left: middle - half, right: middle + half }
  })
  for (const { id, left, right } of spread.sort((a, b) => a.left - b.left)) {
    const last = pieces.at(-1)
    if (last && left < last.right) {
      last.ids.push(id)
      last.right = Math.max(last.right, right)
    } else pieces.push({ ids: [id], left, right })
  }
  return pieces.flatMap(({ ids, left, right }) => {
    const middle = (left + right) / 2
    const view = { scale, W, H, x: words.x + middle * words.scale - middle * scale, y: H - DESIGN.height * scale }
    return ids.map((id): [string, View] => [id, view])
  })
}

/** The cards of the project that have to be moved for its shape, each as large as the room over the subtitles lets it. */
function cardsOf(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts, captions: readonly Area[]): Card[] {
  if (doc.ratio === '9:16') return []
  const layers = [...doc.overlays, ...doc.texts].filter((item) => item.card)
  if (!layers.length) return []
  const { width: W, height: H } = VIDEO_SIZES[doc.ratio]
  const spans = clipSpans(doc)
  // The layers of one scene are one card: each belongs to the clip it shares the most time with.
  const scenes = new Map<number, (Overlay | TextItem)[]>()
  for (const item of layers) {
    const shared = spans.map((span) => Math.min(item.startMs + item.durationMs, span.endMs) - Math.max(item.startMs, span.startMs))
    const scene = shared.indexOf(Math.max(...shared))
    scenes.set(scene, [...(scenes.get(scene) ?? []), item])
  }
  return [...scenes.values()].map((items) => {
    const from = Math.min(...items.map((item) => item.startMs))
    const to = Math.max(...items.map((item) => item.startMs + item.durationMs))
    const meanwhile = (area: Pick<Area, 'from' | 'to'>) => sameTime({ left: 0, right: 0, top: 0, bottom: 0, from, to }, { left: 0, right: 0, top: 0, bottom: 0, ...area })
    const words = items.filter((item): item is TextItem => 'text' in item && item.text.trim() !== '').map((item) => areaOf(ctx, item, fonts, '9:16'))
    const design = words.length
      ? { left: Math.min(...words.map((a) => a.left)), right: Math.max(...words.map((a) => a.right)), top: Math.min(...words.map((a) => a.top)), bottom: Math.max(...words.map((a) => a.bottom)) }
      : { left: 0.08, right: 0.92, top: 0.18, bottom: 0.53 }
    // A source line or a credit that stood over the card goes to the top of the frame, and the card starts under it.
    const above = new Map<string, number>()
    let head = CARD_EDGE
    const over = doc.texts.filter((item) => !item.card && item.text.trim() && !stays(item) && item.transform.y < design.top
      && meanwhile({ from: item.startMs, to: item.startMs + item.durationMs }))
    for (const item of over.sort((a, b) => a.transform.y - b.transform.y)) {
      const area = areaOf(ctx, item, fonts, doc.ratio)
      above.set(item.id, head - area.top)
      head += area.bottom - area.top + GAP
    }
    const subtitles = captions.filter(meanwhile)
    const rooms = subtitles.length
      ? [[head, Math.min(...subtitles.map((a) => a.top)) - GAP], [Math.max(...subtitles.map((a) => a.bottom)) + GAP, 1 - CARD_EDGE]]
      : [[head, CARD_FLOOR]]
    const [top, bottom] = rooms.reduce((best, room) => (room[1] - room[0] > best[1] - best[0] ? room : best))
    const scale = Math.max(SMALLEST, Math.min(
      1,
      ((bottom - top) * H) / ((design.bottom - design.top) * DESIGN.height),
      ((1 - 2 * CARD_SIDE) * W) / ((design.right - design.left) * DESIGN.width),
    ))
    const view = {
      scale, W, H,
      x: (W - DESIGN.width * scale) / 2,
      y: ((top + bottom) / 2) * H - ((design.top + design.bottom) / 2) * DESIGN.height * scale,
    }
    const foot = items.filter((item): item is Overlay => !('text' in item) && item.radius > 0 && item.transform.y >= FOOT)
    const under = subtitles.length ? Math.max(...subtitles.map((a) => a.bottom)) : (view.y + design.bottom * DESIGN.height * scale) / H
    const views = new Map([...items.map((item): [string, View] => [item.id, view]), ...footViews(foot, view, (1 - under) * H)])
    return { views, above }
  })
}

/** Where every text goes, and which cards had to be moved. */
function arrange(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts): { places: Map<string, Placement>; cards: Card[] } {
  const result = new Map<string, Placement>()
  const shown = doc.texts.filter((item) => item.text.trim())
  const captions = captionAreas(ctx, doc, fonts, doc.ratio)
  const cards = cardsOf(ctx, doc, fonts, captions)
  for (const { views, above } of cards) {
    for (const item of shown) {
      const view = views.get(item.id)
      if (view) result.set(item.id, { dy: 0, fit: view.scale, view })
    }
    for (const [id, dy] of above) result.set(id, { dy, fit: 1 })
  }
  // What a card has placed stays there; the other texts go round it.
  const set = shown.filter((item) => result.has(item.id))
  const rest = shown.filter((item) => !result.has(item.id))
  const obstacles = [
    ...captions.map((area) => ({ area, credit: false })),
    ...set.map((item) => ({ area: areaOf(ctx, placed(item, result.get(item.id)), fonts, doc.ratio), credit: isCredit(doc, item) })),
    ...rest.filter(stays).map((item) => {
      // A text the owner placed keeps its place, unless it is so long that it had to shrink: then it is brought in.
      const fit = fitToFrame(ctx, item, fonts, doc.ratio)
      let area = areaOf(ctx, placed(item, { dy: 0, fit }), fonts, doc.ratio)
      if (fit !== 1) {
        const dy = intoFrame(area) - area.top
        area = { ...area, top: area.top + dy, bottom: area.bottom + dy }
        result.set(item.id, { dy, fit })
      }
      const credit = isCredit(doc, item)
      const air = credit && isSoft(item.style.box) ? CREDIT_AIR : 0
      return { area: { ...area, top: area.top - air, bottom: area.bottom + air }, credit }
    }),
  ]
  // Credits first, then from the top down.
  const moving = rest.filter((item) => !stays(item))
    .map((item) => ({ item, credit: isCredit(doc, item) }))
    .sort((a, b) => Number(b.credit) - Number(a.credit) || a.item.transform.y - b.item.transform.y)

  for (const { item, credit } of moving) {
    let fit = fitToFrame(ctx, item, fonts, doc.ratio)
    let now = areaOf(ctx, placed(item, { dy: 0, fit }), fonts, doc.ratio)
    const shrink = () => {
      fit *= 0.92
      now = areaOf(ctx, placed(item, { dy: 0, fit }), fonts, doc.ratio)
    }
    if (!credit) {
      const tall = areaOf(ctx, item, fonts, '9:16')
      const most = Math.min(MOST, Math.max(TALLEST, tall.bottom - tall.top))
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
    top ??= intoFrame(now)
    // Only what really has to move does: a text that was fine keeps its exact place.
    const out = now.top < 0 || now.bottom > 1
    const dy = out || blockers.some((other) => covers(now, other)) ? top - now.top : 0
    if (dy || fit !== 1) result.set(item.id, { dy, fit })
    const air = credit && isSoft(item.style.box) ? CREDIT_AIR : 0
    obstacles.push({ area: { ...now, top: now.top + dy - air, bottom: now.bottom + dy + air }, credit })
  }
  return { places: result, cards }
}

/** How each text of the project is placed in its shape; a text that is missing stays as it was made. */
export function placeTexts(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts): ReadonlyMap<string, Placement> {
  return arrange(ctx, doc, fonts).places
}

/** The layers as they are drawn: the shapes, the texts under the subtitles, and the credits over everything. */
export interface Layered { overlays: Overlay[]; under: TextItem[]; credits: TextItem[] }

const made = new WeakMap<VideoDoc, { epoch: number; fontFamily: Fonts['fontFamily']; texts: Layered }>()

/** Kept per project, but only for a caller that says when its fonts change. */
export function layered(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts): Layered {
  const kept = made.get(doc)
  if (kept && kept.epoch === fonts.epoch && kept.fontFamily === fonts.fontFamily) return kept.texts
  const { places, cards } = arrange(ctx, doc, fonts)
  const views = new Map(cards.flatMap((card) => [...card.views]))
  const texts: Layered = {
    overlays: doc.overlays.map((item) => {
      const view = views.get(item.id)
      return view ? shapeIn(item, view) : item
    }),
    under: [], credits: [],
  }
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

/** The texts that still reach out of the frame as they are placed: the editor says so instead of cutting them. */
export function outOfFrame(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts): TextItem[] {
  const places = placeTexts(ctx, doc, fonts)
  // A hair over the edge is the box's padding, not words lost.
  const over = 0.005
  return doc.texts.filter((item) => {
    if (!item.text.trim()) return false
    const area = areaOf(ctx, placed(item, places.get(item.id)), fonts, doc.ratio)
    return area.left < -over || area.right > 1 + over || area.top < -over || area.bottom > 1 + over
  })
}

/** The named texts put down where they are seen now, to stay there: what the owner's first move of one does. */
export function pinTexts(ctx: CanvasRenderingContext2D, doc: VideoDoc, fonts: Fonts, ids: ReadonlySet<string>): VideoDoc {
  // This runs while the owner drags, so nothing is measured where nothing can change.
  const loose = doc.texts.some((item) => ids.has(item.id) && !item.pinned)
  if (!loose && !(doc.ratio !== '9:16' && [...doc.texts, ...doc.overlays].some((item) => item.card && ids.has(item.id)))) return doc
  const { places, cards } = arrange(ctx, doc, fonts)
  // A card moved for this shape leaves its design whole, or what stays of it would jump.
  const left = cards.filter((card) => [...card.views.keys()].some((id) => ids.has(id)))
  const whole = new Map(left.flatMap((card) => [...card.views]))
  const all = new Set([...ids, ...whole.keys(), ...left.flatMap((card) => [...card.above.keys()])])
  /** Taken out of its card: it is where it is seen now. */
  const freed = <T extends TextItem | Overlay>(item: T): T => {
    if (!whole.has(item.id)) return item
    const free = { ...item }
    delete free.card
    return free
  }
  return {
    ...doc,
    texts: doc.texts.map((item) => (all.has(item.id) && (!item.pinned || whole.has(item.id)) ? { ...freed(placed(item, places.get(item.id))), pinned: true } : item)),
    overlays: whole.size ? doc.overlays.map((item) => {
      const view = whole.get(item.id)
      return view ? freed(shapeIn(item, view)) : item
    }) : doc.overlays,
  }
}
