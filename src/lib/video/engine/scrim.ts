/**
 * The soft shade behind words with a soft box (`soft.ts`): one gradient down the frame, over the picture and
 * under every letter. It is only as strong as the picture behind the words asks for (`measure.ts`): a dark
 * photo is left nearly as it is, a white sky is dimmed until the letters read, less so for large bold letters
 * than for small ones. A small line, such as a credit, is dimmed only around itself and what is close by. Shades that meet merge,
 * never darker than the strongest, so the photo keeps its life outside the words. Between two of them a bright
 * picture is dimmed too: nearly as much in a narrow strip or on a washed-out sky, where a light stretch would look
 * like a band, and only lightly across a wide stretch of a photo, where the picture is what there is to see.
 */
import { isStyled, textUnit, type Captions, type TextItem, type TextStyle, type VideoDoc } from '../doc'
import { clamp, keyframed } from './anim'
import { captionLayout, captionPages } from './captions'
import type { Layered } from './layout'
import { clipGrids, toneOf, type Area, type Grid, type PaintPicture, type Rgb, type Tone } from './measure'
import { isAutoShade, isSoft } from './soft'
import type { Sources } from './sources'
import { inkOf, resolveFont } from './text'
import { clipSpans, projectDurationMs, type ClipSpan } from './time'

/** A shade comes over this long before its words, and goes over this long after them. */
const IN_MS = 250
const OUT_MS = 500
/** From one clip's strength to the next's, around the cut. A frame's shade looks at the clips this near. */
export const CLIP_MS = 500
/** Words closer than this share one shade: subtitle pages, and titles that follow each other in one place. */
const BRIDGE_MS = 2000
/** A shade whose words end this near the end of the video stays to the end, so the last picture does not light up. */
const HOLD_END_MS = 3000
/** Subtitles that start this soon have their shade from the first frame. */
const HOLD_START_MS = 1000
/** Shares of the height: full strength a little past the words, then a long fade. */
const PAD = 0.015
/** A text resting this opaque or more has its whole shade: the source line rests just under 1. */
const FULL_OPACITY = 0.95
const FADE = 0.13
/** A small line's shade stays by it: a shorter fade, and it never runs to an edge. */
const SMALL_FADE = 0.09
/** A shade this near the top or bottom edge runs into it: no strip of bright picture is left beyond the words. */
const TO_EDGE = 0.2
/** Steps of the gradient; `PAD` is wider than one step, so the letters always get the full strength. */
const STEPS = 100
/**
 * The contrast the letters get, a little over what they need: 3:1 for large bold ones, 4.5:1 for the rest. Large
 * is from `LARGE` of `textUnit` (about 19 points on a phone) at its smallest, bold from weight `BOLD` or a face
 * that has a single, heavy weight.
 */
const LARGE_CONTRAST = 3.2
const CONTRAST = 4.8
const LARGE = 0.05
const BOLD = 700
const HEAVY_FACES = ['Anton', 'Archivo Black']
/** The least and most a shade is for its contrast. */
const LEAST = 0.1
const MOST = 0.82
/**
 * Between two shades a bright picture is dimmed to at least a share of the weaker one: `FULL_FLOOR` in a strip up to
 * `NARROW` of the height, easing to `LIGHT_FLOOR` from `WIDE` on. A stretch that is near white for `WASHED[1]` of it
 * gets `FULL_FLOOR` however wide it is: there any lighter stretch reads as a band.
 */
const FULL_FLOOR = 0.85
const LIGHT_FLOOR = 0.4
const NARROW = 0.1
const WIDE = 0.3
const WASHED = [0.25, 0.5]
/** Mean brightness (0 to 255) of the picture in a gap: below `DIM` nothing is added, above `BRIGHT` the whole floor. */
const DIM = 60
const BRIGHT = 130

interface When { from: number; to: number }

/** Words with a soft box that are on screen now or about to be. */
interface Words {
  /** While their shade stands. */
  shown: When[]
  /** Where their letters are now, in fractions of the height: the shade lies there. */
  top: number
  bottom: number
  /** Everywhere their letters get to: the picture there decides how strong the shade is. */
  judged: Area
  inks: string[]
  box: NonNullable<TextStyle['box']>
  /** What the letters are to reach on their shaded picture. */
  contrast: number
  /** Letters too small to count as large: their shade stays around them. */
  small: boolean
  /** 0..1 of the shade: its coming and going, and the words' own fading. */
  weight: number
}

/** A stretch of the height to darken, in px. */
interface Band { top: number; bottom: number; alpha: number; color: string; shown: When[]; fade: number; small: boolean }

/** What letters of `style`, drawn at `scale` of their size, ask of their shade. */
function needs(style: TextStyle, scale = 1): Pick<Words, 'contrast' | 'small'> {
  const face = resolveFont(style.font, style.weight)
  const small = style.size * scale < LARGE
  const bold = face.weight >= BOLD || HEAVY_FACES.includes(face.name)
  return { contrast: !small && bold ? LARGE_CONTRAST : CONTRAST, small }
}

const smooth = (t: number) => t * t * (3 - 2 * t)

/** 1 from `from` to `to`, easing to 0 over `before` and `after` them. */
const presence = (atMs: number, { from, to }: When, before: number, after: number) =>
  smooth(clamp(atMs < from ? 1 - (from - atMs) / before : atMs > to ? 1 - (atMs - to) / after : 1, 0, 1))

const weightOf = (atMs: number, shown: When[]) => shown.reduce((most, when) => Math.max(most, presence(atMs, when, IN_MS, OUT_MS)), 0)

const rgbOf = (color: string): Rgb => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)) as Rgb

/** Relative luminance, as contrast is reckoned (WCAG). */
const luminance = (rgb: readonly number[]) => {
  const [r, g, b] = rgb.map((value) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The least strength of `shade` at which letters of `ink` read on the picture; `null` when none does it. */
function leastFor(tone: Tone, ink: Rgb, shade: Rgb, contrast: number): number | null {
  const letters = luminance(ink)
  const darkens = luminance(shade) < letters
  const under = darkens ? tone.light : tone.dark
  const reads = (alpha: number) => {
    const behind = luminance(under.map((value, i) => value + (shade[i] - value) * alpha))
    return (darkens ? (letters + 0.05) / (behind + 0.05) : (behind + 0.05) / (letters + 0.05)) >= contrast
  }
  if (reads(0)) return 0
  if (!reads(1)) return null
  let low = 0
  let high = 1
  for (let step = 0; step < 10; step++) {
    const middle = (low + high) / 2
    if (reads(middle)) high = middle
    else low = middle
  }
  return high
}

/** The strength the letters ask for. Letters no shade can make readable get what the box says, and no more. */
const strengthFor = (tone: Tone, words: Pick<Words, 'inks' | 'box' | 'contrast'>) =>
  Math.max(...words.inks.map((ink) => {
    const least = leastFor(tone, rgbOf(ink), rgbOf(words.box.color), words.contrast)
    return least === null ? words.box.opacity : clamp(least, LEAST, MOST)
  }))

interface Scene {
  spans: ClipSpan[]
  total: number
  grids(span: ClipSpan): Grid[] | null
}

/**
 * A value that follows the clips: each clip under the words has one of its own, and it eases from one to the next
 * around the cut, always early enough for the picture that asks for more. `unknown` stands in for a clip on screen
 * that can't be measured yet.
 */
function overClips(scene: Scene, atMs: number, shown: When[], value: (grids: Grid[]) => number, unknown: number): number {
  let most = 0
  for (const [i, span] of scene.spans.entries()) {
    const when = { from: span.startMs, to: i === scene.spans.length - 1 ? Math.max(scene.total, span.endMs) : span.endMs }
    const weight = presence(atMs, when, CLIP_MS, CLIP_MS)
    if (!weight || !shown.some((words) => Math.min(when.to, words.to) - Math.max(when.from, words.from) > 100)) continue
    const grids = scene.grids(span)
    if (grids) most = Math.max(most, value(grids) * weight)
    else if (atMs >= when.from && atMs <= when.to) most = Math.max(most, unknown)
  }
  return scene.spans.length ? most : unknown
}

function textWords(ctx: CanvasRenderingContext2D, items: TextItem[], atMs: number, total: number, sources: Pick<Sources, 'fontFamily'>, W: number, H: number): Words[] {
  const soft = items.filter((item) => item.style.box && isSoft(item.style.box) && item.text.trim())
  return soft.flatMap((item) => {
    const box = item.style.box!
    let to = item.startMs + item.durationMs
    // The next title in the same place takes the shade over.
    const next = soft.filter((other) => other.startMs >= to && other.startMs - to < BRIDGE_MS && Math.abs(other.transform.y - item.transform.y) < 0.12)
    if (next.length) to = Math.min(...next.map((other) => other.startMs))
    if (total - to < HOLD_END_MS) to = Math.max(to, total)
    const shown = [{ from: item.startMs, to }]
    const presentWeight = weightOf(atMs, shown)
    if (!presentWeight) return []
    // Where the text rests: the shade does not slide or pop with it.
    const local = (ms: number) => keyframed(item.transform, item.keyframes, clamp(ms, 0, item.durationMs))
    const now = local(atMs - item.startMs)
    const weight = presentWeight * clamp(now.opacity / FULL_OPACITY, 0, 1)
    if (weight <= 0 || now.scale <= 0) return []

    const ink = inkOf(ctx, item, sources, W, H)
    const reach = (state: typeof now) => {
      const angle = (state.rotation * Math.PI) / 180
      const sin = Math.abs(Math.sin(angle))
      const cos = Math.abs(Math.cos(angle))
      const halfWidth = ((cos * ink.width + sin * ink.height) * state.scale) / 2
      const halfHeight = ((sin * ink.width + cos * ink.height) * state.scale) / 2
      // Letters set to one side stand beside the middle of the text's box.
      const x = state.x * W + ((ink.left + ink.right) / 2 - ink.block.width / 2) * state.scale
      return { left: (x - halfWidth) / W, right: (x + halfWidth) / W, top: (state.y * H - halfHeight) / H, bottom: (state.y * H + halfHeight) / H }
    }
    const here = reach(now)
    // Measured over everywhere the text rests, so a moving one keeps one strength.
    const rests = item.keyframes.map((frame) => local(frame.atMs))
    const all = [here, ...rests.map(reach)]
    const judged = {
      left: Math.min(...all.map((area) => area.left)), right: Math.max(...all.map((area) => area.right)),
      top: Math.min(...all.map((area) => area.top)), bottom: Math.max(...all.map((area) => area.bottom)),
    }
    const smallest = Math.min(...(rests.length ? rests : [now]).map((state) => state.scale))
    return [{ shown, top: here.top, bottom: here.bottom, judged, inks: [item.style.color], box, weight, ...needs(item.style, smallest) }]
  })
}

const sizes = new WeakMap<Captions, Map<string, { width: number; height: number }>>()

/**
 * The widest line and the tallest page of the track, two lines at least, so the shade neither jumps nor changes its
 * strength from page to page.
 */
function captionSize(ctx: CanvasRenderingContext2D, captions: Captions, sources: Pick<Sources, 'fontFamily'> & { epoch?: number }, W: number, H: number) {
  let known = sizes.get(captions)
  if (!known) sizes.set(captions, (known = new Map()))
  const key = `${W}x${H}|${sources.epoch}`
  let size = known.get(key)
  if (size === undefined) {
    let width = 0
    let height = 2 * captions.style.size * textUnit(W, H) * captions.style.lineHeight
    for (const page of captionPages(captions.words, captions.preset === 'single' ? 1 : captions.wordsPerView)) {
      const layout = captionLayout(ctx, captions, page.startMs, sources, W, H)
      if (!layout) continue
      height = Math.max(height, layout.height)
      width = Math.max(width, ...layout.lines.map((line) => line.width))
    }
    known.set(key, (size = { width, height }))
  }
  return size
}

function captionWords(ctx: CanvasRenderingContext2D, doc: VideoDoc, atMs: number, total: number, sources: Sources, W: number, H: number): Words | null {
  const { captions } = doc
  const box = captions.style.box
  if (!captions.on || !box || !isSoft(box)) return null
  const shown: When[] = []
  for (const page of captionPages(captions.words, captions.preset === 'single' ? 1 : captions.wordsPerView)) {
    const last = shown.at(-1)
    if (last && page.startMs - last.to < BRIDGE_MS) last.to = page.endMs
    else shown.push({ from: page.startMs, to: page.endMs })
  }
  const first = shown[0]
  const last = shown.at(-1)
  if (first && first.from < HOLD_START_MS) first.from = 0
  if (last && total - last.to < HOLD_END_MS) last.to = Math.max(last.to, total)
  const weight = weightOf(atMs, shown)
  if (!weight) return null
  const { width, height } = captionSize(ctx, captions, sources, W, H)
  const top = clamp(captions.y * H - height / 2, 0, Math.max(0, H - height))
  // The word being said is often in the highlight colour, which may ask for more than the rest.
  const inks = captions.preset === 'karaoke' || captions.preset === 'bold' || captions.preset === 'pop' || (isStyled(captions.preset) && captions.preset !== 'plain' && captions.preset !== 'mark') ? [captions.style.color, captions.highlight] : [captions.style.color]
  // Only the picture the letters can stand on is judged, with a little room for the word that pops.
  const half = width / 2 / W + 0.02
  const judged = { left: 0.5 - half, right: 0.5 + half, top: top / H, bottom: (top + height) / H }
  return { shown, top: judged.top, bottom: judged.bottom, judged, inks, box, weight, ...needs(captions.style) }
}

const rgba = (color: string, alpha: number) => `rgba(${rgbOf(color).join(',')},${alpha.toFixed(4)})`
/** 1 from `from` to `to`, fading to 0 over `above` and `below`. */
const within = (y: number, from: number, to: number, above: number, below: number) => {
  const t = y < from ? 1 - (from - y) / above : y > to ? 1 - (y - to) / below : 1
  return smooth(clamp(t, 0, 1))
}

/**
 * The stretches between a shade and each one below it, with the least strength they get. Every pair, not only
 * neighbours: a shade that is only just coming or going, such as a title handing over to the next, then only adds its
 * own stretches and never takes the floor from the two around it. A small line holds a floor only over a short stretch.
 */
function gapsBetween(scene: Scene, atMs: number, bands: Band[], H: number) {
  return bands.flatMap((upper) => bands.flatMap((lower) => {
    if (lower.top - upper.bottom < 1) return []
    const area = { left: 0, right: 1, top: upper.bottom / H, bottom: lower.top / H }
    const narrow = smooth(clamp((WIDE - (lower.top - upper.bottom) / H) / (WIDE - NARROW), 0, 1))
    const share = overClips(scene, atMs, [...upper.shown, ...lower.shown], (grids) => {
      const { mean, white } = toneOf(grids, area)
      const washed = smooth(clamp((white - WASHED[0]) / (WASHED[1] - WASHED[0]), 0, 1))
      return smooth(clamp((mean - DIM) / (BRIGHT - DIM), 0, 1)) * (LIGHT_FLOOR + (FULL_FLOOR - LIGHT_FLOOR) * Math.max(narrow, washed))
    }, FULL_FLOOR)
    // A credit far from the other words darkens nothing between them and itself.
    const reach = upper.small || lower.small ? Math.min(1, 2 * narrow) : 1
    const cap = Math.min(upper.alpha, lower.alpha) * reach
    // The floor fades out inside the two shades, never past them: the picture below the subtitles is left alone.
    return share * cap > 0 ? [{ top: upper.bottom, bottom: lower.top, alpha: share * cap, cap, above: upper.bottom - upper.top, below: lower.bottom - lower.top }] : []
  }))
}

export function drawScrim(ctx: CanvasRenderingContext2D, doc: VideoDoc, texts: Layered, atMs: number, sources: Sources, W: number, H: number, paint: PaintPicture): void {
  const total = projectDurationMs(doc)
  const items = [...texts.under, ...texts.credits]
  const caption = captionWords(ctx, doc, atMs, total, sources, W, H)
  const words = [...textWords(ctx, items, atMs, total, sources, W, H), ...(caption ? [caption] : [])]
  if (!words.length) return

  const known = new Map<ClipSpan, Grid[] | null>()
  const scene: Scene = {
    spans: clipSpans(doc),
    total,
    grids(span) {
      let grids = known.get(span)
      if (grids === undefined) known.set(span, (grids = clipGrids(doc, span, sources, paint)))
      return grids
    },
  }
  const bands: Band[] = words.map((own) => {
    const { box, judged, shown, weight, small } = own
    // A strength the owner set is theirs; the two the app sets follow the picture.
    const strength = isAutoShade(box)
      ? overClips(scene, atMs, shown, (grids) => strengthFor(toneOf(grids, judged), own), box.opacity)
      : box.opacity
    const top = own.top * H
    const bottom = own.bottom * H
    const band = { alpha: strength * weight, color: box.color, shown, small }
    if (small) return { ...band, top, bottom, fade: SMALL_FADE * H }
    return { ...band, top: top < TO_EDGE * H ? 0 : top, bottom: bottom > (1 - TO_EDGE) * H ? H : bottom, fade: FADE * H }
  }).filter((band) => band.alpha > 0)

  const pad = PAD * H
  const fade = FADE * H
  for (const color of new Set(bands.map((band) => band.color))) {
    const own = bands.filter((band) => band.color === color).sort((a, b) => a.alpha - b.alpha)
    const gaps = gapsBetween(scene, atMs, own, H)
    const gradient = ctx.createLinearGradient(0, 0, 0, H)
    for (let step = 0; step <= STEPS; step++) {
      const y = (step / STEPS) * H
      // Weakest first, each shade adds only what it has over those under it, as far as it reaches here: fades
      // that meet fill each other in, none goes past the strongest, and no edge shows where one takes over.
      const shade = own.reduce((under, band) => under + Math.max(0, band.alpha - under) * within(y, band.top - pad, band.bottom + pad, band.fade, band.fade), 0)
      // The floor lifts what is light and leaves what is full as it is, without an edge between the two.
      const lifted = gaps.reduce((most, gap) => {
        const floor = gap.alpha * within(y, gap.top, gap.bottom, Math.min(fade, gap.above), Math.min(fade, gap.below))
        return Math.max(most, shade + floor * Math.max(0, 1 - shade / gap.cap))
      }, shade)
      gradient.addColorStop(step / STEPS, rgba(color, lifted))
    }
    ctx.save()
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, W, H)
    ctx.restore()
  }
}
