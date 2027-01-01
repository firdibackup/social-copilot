/**
 * How light the picture is behind words, for the shade of a soft box (`scrim.ts`). The picture alone, without
 * words, is looked at once per clip, at times across it, so the shade holds one strength while the picture moves.
 * It is drawn at a quarter of the video's size whatever the output, so the preview and the render find the same.
 */
import { VIDEO_SIZES, VIDEO_FPS, type Media, type VideoDoc } from '../doc'
import { componentsIn, contentsDoc } from '../nested'
import { clamp } from './anim'
import { isAutoShade } from './soft'
import type { Sources } from './sources'
import { clipLocalMs, clipMedia, clipSpans, innerTimeMs, isVisible, playItems, projectDurationMs, sourceTimeMs, videoNeeds, type ClipSpan } from './time'

/** Where in a clip the picture is looked at, so a motion is seen from end to end. */
const SHOTS = [0, 0.25, 0.5, 0.75, 1]
/** Side of a measured block, in px of the quarter-size frame: far smaller than a letter's surroundings. */
const BLOCK = 3
/** Clips whose measurements are kept; each takes about 430 KB. */
const KEPT = 80
/**
 * The lightest and darkest are looked for in patches the size of a few letters, in shares of the frame's short side,
 * so one bright dish behind one word counts even when the rest of the line is dark.
 */
const PATCH = { across: 0.2, down: 0.07 }
/** Brightness from which a block counts as near white. */
const NEAR_WHITE = 230

export type Rgb = [number, number, number]

/**
 * Every block of one look at the picture, as the mean colour of its lighter pixels and of its darker ones: a glint on
 * sauce or the grain of rice is what a letter has to stand out from, and the plain mean of a block loses it.
 */
export interface Grid { cols: number; rows: number; light: Uint8Array; dark: Uint8Array }

/** A stretch of the frame, in fractions of it. */
export interface Area { left: number; right: number; top: number; bottom: number }

export interface Tone {
  /** The colour only 5% of the stretch is lighter than, and the one only 5% is darker than. */
  light: Rgb
  dark: Rgb
  /** Mean brightness, 0 to 255. */
  mean: number
  /** Share of the stretch that is near white. */
  white: number
}

/** Draws the picture of one clip and what lies on it at `atMs`, without any words. */
export type PaintPicture = (ctx: CanvasRenderingContext2D, doc: VideoDoc, span: ClipSpan, atMs: number, sources: Sources) => void

export const hasAutoShade = (doc: Pick<VideoDoc, 'texts' | 'captions'>) =>
  (doc.captions.on && isAutoShade(doc.captions.style.box)) || doc.texts.some((item) => isAutoShade(item.style.box))

/** The times one clip is looked at, on the video's clock. */
function shotTimes(doc: VideoDoc, span: ClipSpan): number[] {
  const last = Math.max(span.startMs, span.endMs - 1000 / VIDEO_FPS)
  const times = SHOTS.map((share) => span.startMs + share * (last - span.startMs))
  // An overlay that comes and goes between two looks gets one of its own.
  for (const item of doc.overlays) {
    const from = Math.max(item.startMs, span.startMs)
    const to = Math.min(item.startMs + item.durationMs, span.endMs)
    if (from < to) times.push((from + to) / 2)
  }
  return times
}

/** The videos on screen at one look, each at its place in its source file: what `drawFrame` would ask for. */
function videosAt(doc: VideoDoc, span: ClipSpan, atMs: number): { assetId: string; sourceMs: number }[] {
  const shown: { media: Media; localMs: number }[] = [
    ...clipMedia(span.clip).map(({ media }) => ({ media, localMs: clipLocalMs(span.clip, atMs - span.startMs) })),
    ...doc.overlays.filter((item) => isVisible(item, atMs)).map((item) => ({ media: item.media, localMs: atMs - item.startMs })),
  ]
  return shown.flatMap(({ media, localMs }) =>
    media.kind === 'video' ? [{ assetId: media.assetId, sourceMs: sourceTimeMs(media, localMs) }]
      : media.kind === 'group' ? videoNeeds(contentsDoc(media, doc.ratio), innerTimeMs(media, localMs))
        : [])
}

/** A video frame is read for measuring at most this many px on its long side, in the preview and the render alike. */
export const STILL_SIDE = 480

/** The video frames the shade is measured on, of every clip or those at `clips`: `DrawSources.still` must answer these. */
export function stillNeeds(doc: VideoDoc, clips?: ReadonlySet<number>): { assetId: string; sourceMs: number }[] {
  const needs = new Map<string, { assetId: string; sourceMs: number }>()
  // The words in a component have a picture of their own behind them.
  for (const media of componentsIn({ clips: clips ? doc.clips.filter((_, i) => clips.has(i)) : doc.clips, overlays: doc.overlays })) {
    for (const need of stillNeeds(contentsDoc(media, doc.ratio))) needs.set(`${need.assetId}@${need.sourceMs}`, need)
  }
  if (!hasAutoShade(doc)) return [...needs.values()]
  for (const span of clipSpans(doc)) {
    if (clips && !clips.has(span.index)) continue
    for (const atMs of shotTimes(doc, span)) {
      for (const need of videosAt(doc, span, atMs)) needs.set(`${need.assetId}@${need.sourceMs}`, need)
    }
  }
  return [...needs.values()]
}

/** The pictures a look needs, each with its size; `null` while one has not arrived. */
function arrived(doc: VideoDoc, span: ClipSpan, times: number[], sources: Sources): string[] | null {
  const sizes: string[] = []
  const overlays = doc.overlays.filter((item) => item.startMs < span.endMs && item.startMs + item.durationMs > span.startMs)
  const components = new Set([span.clip, ...overlays].flatMap(({ id, media }) => (media.kind === 'group' ? [id] : [])))
  const nested = components.size ? playItems(doc).filter((item) => components.has(item.top) && item.startMs < span.endMs && item.endMs > span.startMs) : []
  for (const { media } of [span.clip, ...overlays, ...nested]) {
    if (media.kind !== 'image') continue
    const picture = sources.picture(media.assetId, null)
    if (!picture) return null
    sizes.push(`${media.assetId}:${picture.width}x${picture.height}`)
  }
  for (const atMs of times) {
    for (const { assetId, sourceMs } of videosAt(doc, span, atMs)) {
      const picture = sources.still(assetId, sourceMs)
      if (!picture) return null
      sizes.push(`${assetId}:${picture.width}x${picture.height}`)
    }
  }
  return sizes
}

function gridOf(data: Uint8ClampedArray, width: number, height: number): Grid {
  const cols = Math.max(1, Math.floor(width / BLOCK))
  const rows = Math.max(1, Math.floor(height / BLOCK))
  const light = new Uint8Array(cols * rows * 3)
  const dark = new Uint8Array(cols * rows * 3)
  const side = Math.min(BLOCK, width, height)
  const pixels = side * side
  const offsets = Array.from({ length: pixels }, (_, i) => (Math.floor(i / side) * width + (i % side)) * 4)
  const lumas = new Float64Array(pixels)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const corner = (row * side * width + col * side) * 4
      let total = 0
      for (let i = 0; i < pixels; i++) {
        const at = corner + offsets[i]
        total += lumas[i] = 0.2126 * data[at] + 0.7152 * data[at + 1] + 0.0722 * data[at + 2]
      }
      const mean = total / pixels
      // Sums of the block's lighter pixels and of its darker ones, in plain numbers: this runs on every block.
      let lr = 0, lg = 0, lb = 0, ln = 0, dr = 0, dg = 0, db = 0, dn = 0
      for (let i = 0; i < pixels; i++) {
        const at = corner + offsets[i]
        const r = data[at], g = data[at + 1], b = data[at + 2]
        // Half a level of slack, so a flat block counts whole on both sides.
        if (lumas[i] >= mean - 0.5) { lr += r; lg += g; lb += b; ln++ }
        if (lumas[i] <= mean + 0.5) { dr += r; dg += g; db += b; dn++ }
      }
      const to = (row * cols + col) * 3
      light[to] = Math.round(lr / ln)
      light[to + 1] = Math.round(lg / ln)
      light[to + 2] = Math.round(lb / ln)
      dark[to] = Math.round(dr / dn)
      dark[to + 1] = Math.round(dg / dn)
      dark[to + 2] = Math.round(db / dn)
    }
  }
  return { cols, rows, light, dark }
}

const measured = new WeakMap<Sources['scratch'], Map<string, Grid[]>>()

/** Every look at one clip's picture; `null` while a picture it shows has not arrived, or can't be read. */
export function clipGrids(doc: VideoDoc, span: ClipSpan, sources: Sources, paint: PaintPicture): Grid[] | null {
  const times = shotTimes(doc, span)
  const sizes = arrived(doc, span, times, sources)
  if (!sizes) return null
  let kept = measured.get(sources.scratch)
  if (!kept) measured.set(sources.scratch, (kept = new Map()))
  const overlays = doc.overlays.filter((item) => item.startMs < span.endMs && item.startMs + item.durationMs > span.startMs)
  const key = JSON.stringify([doc.ratio, doc.background, span.clip, span.startMs, overlays, sizes])
  const found = kept.get(key)
  if (found) {
    kept.delete(key)
    kept.set(key, found)
    return found
  }

  const { width, height } = VIDEO_SIZES[doc.ratio]
  const sample = sources.scratch('shade:sample', width / 4, height / 4)
  const stills: Sources = { ...sources, picture: (assetId, sourceMs) => (sourceMs === null ? sources.picture(assetId, null) : sources.still(assetId, sourceMs)), frame: { width: sample.width, height: sample.height, ratio: doc.ratio } }
  const grids: Grid[] = []
  for (const atMs of times) {
    sample.ctx.save()
    paint(sample.ctx, doc, span, atMs, stills)
    sample.ctx.restore()
    try {
      grids.push(gridOf(sample.ctx.getImageData(0, 0, sample.width, sample.height).data, sample.width, sample.height))
    } catch {
      // A picture from elsewhere without leave to read it taints the canvas.
      return null
    }
  }
  kept.set(key, grids)
  if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
  return grids
}

/** The clips of a document that have arrived, measured ahead of the frame that needs them. */
export function measureClips(doc: VideoDoc, sources: Sources, paint: PaintPicture, index?: number): void {
  if (!hasAutoShade(doc) || projectDurationMs(doc) <= 0) return
  for (const span of clipSpans(doc)) if (index === undefined || span.index === index) clipGrids(doc, span, sources, paint)
}

const lumaOf = (rgb: Uint8Array, at: number) => Math.round(0.2126 * rgb[at] + 0.7152 * rgb[at + 1] + 0.0722 * rgb[at + 2])

interface Cells { left: number; right: number; top: number; bottom: number }

/** The patches that cover a stretch, each half over the one before. */
function patchesOf({ left, right, top, bottom }: Cells, across: number, down: number): Cells[] {
  const starts = (from: number, to: number, size: number) => {
    const last = Math.max(from, to - size)
    const step = Math.max(1, Math.floor(size / 2))
    return Array.from({ length: Math.ceil((last - from) / step) + 1 }, (_, i) => Math.min(last, from + i * step))
  }
  return starts(top, bottom, down).flatMap((y) =>
    starts(left, right, across).map((x) => ({ left: x, right: Math.min(right, x + across), top: y, bottom: Math.min(bottom, y + down) })))
}

const tones = new WeakMap<readonly Grid[], Map<string, Tone>>()

/**
 * How light a stretch of the picture gets over all the looks at it. Every frame asks again, so the answer is kept
 * with the looks, by the blocks the stretch covers: a stretch that moves less than a block is the same question.
 */
export function toneOf(grids: readonly Grid[], area: Area): Tone {
  const [first] = grids
  const key = first ? cellsOf(area, first).join() : ''
  let kept = tones.get(grids)
  if (!kept) tones.set(grids, (kept = new Map()))
  let tone = kept.get(key)
  if (!tone) kept.set(key, (tone = readTone(grids, area)))
  return tone
}

/** The blocks a stretch covers, as first and one past last. */
function cellsOf(area: Area, { cols, rows }: Grid): [left: number, right: number, top: number, bottom: number] {
  const left = clamp(Math.floor(area.left * cols), 0, cols - 1)
  const right = clamp(Math.ceil(area.right * cols), left + 1, cols)
  const top = clamp(Math.floor(area.top * rows), 0, rows - 1)
  const bottom = clamp(Math.ceil(area.bottom * rows), top + 1, rows)
  return [left, right, top, bottom]
}

function readTone(grids: readonly Grid[], area: Area): Tone {
  const tone: Tone = { light: [0, 0, 0], dark: [255, 255, 255], mean: 0, white: 0 }
  let lightest = -1
  let darkest = 256
  const held = new Int32Array(256)
  const one = new Int32Array(256)
  for (const grid of grids) {
    const { cols, rows, light, dark } = grid
    const [left, right, top, bottom] = cellsOf(area, grid)
    const short = Math.min(cols, rows)
    let sum = 0
    let white = 0
    for (let row = top; row < bottom; row++) {
      for (let col = left; col < right; col++) {
        const luma = (lumaOf(light, (row * cols + col) * 3) + lumaOf(dark, (row * cols + col) * 3)) / 2
        sum += luma
        if (luma > NEAR_WHITE) white++
      }
    }
    const blocks = (right - left) * (bottom - top)
    tone.mean = Math.max(tone.mean, sum / blocks)
    tone.white = Math.max(tone.white, white / blocks)
    for (const patch of patchesOf({ left, right, top, bottom }, Math.round(PATCH.across * short), Math.round(PATCH.down * short))) {
      const count = (patch.right - patch.left) * (patch.bottom - patch.top)
      /** The colour of the block only `share` of the patch's blocks are darker than, and its brightness. */
      const at = (rgb: Uint8Array, share: number): [number, Rgb] => {
        held.fill(0)
        for (let row = patch.top; row < patch.bottom; row++) {
          for (let col = patch.left; col < patch.right; col++) {
            const place = (row * cols + col) * 3
            const luma = lumaOf(rgb, place)
            held[luma]++
            one[luma] = place
          }
        }
        let luma = 0
        for (let seen = held[0]; seen < share * count && luma < 255; seen += held[++luma]);
        return [luma, [rgb[one[luma]], rgb[one[luma] + 1], rgb[one[luma] + 2]]]
      }
      const [high, lightColour] = at(light, 0.95)
      const [low, darkColour] = at(dark, 0.05)
      if (high > lightest) { lightest = high; tone.light = lightColour }
      if (low < darkest) { darkest = low; tone.dark = darkColour }
    }
  }
  return tone
}
