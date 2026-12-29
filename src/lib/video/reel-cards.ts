/**
 * Designed cards for the scenes of a reel that have no fitting picture. A card is made of the layers every project
 * has (a colour clip, shapes, texts), so the owner edits it like anything else. Pure: no canvas, no network.
 *
 * Everything is laid out for 9:16 in shares of the width (`u`), between the credit and the subtitles. The shapes run
 * on below, where Instagram puts its buttons. Every layer is marked `card`: in the other shapes of video
 * `engine/layout.ts` draws them together, so the design is never taken apart.
 */
import { googleFontOf } from '../google-fonts'
import { contrastRatio } from '../template-brand'
import { newOverlay, newText, TEXT_STYLE } from './defaults'
import type { Anim, CaptionWord, Keyframe, Media, Overlay, TextItem, TextStyle } from './doc'
import { contentWords } from './engine/captions'

export type ReelCard =
  | { kind: 'angka'; value: string; label: string }
  | { kind: 'perbandingan'; rows: { label: string; from: string; to: string; direction: 'naik' | 'turun' }[] }
  | { kind: 'nama'; name: string; note: string }
  | { kind: 'daftar'; title: string; items: string[] }
  /** `accent`: words in `text`. */
  | { kind: 'kalimat'; text: string; accent: string }

export interface CardLook {
  /** The brand's colours, the main one first. */
  colors: string[]
  font?: string
  locale: 'id' | 'en'
  /** For news of a death or a disaster: muted, and almost still. */
  calm: boolean
  /** Any whole number. Two cards after each other with following numbers never look the same. */
  variant: number
}

type Color = Extract<Media, { kind: 'color' }>
export interface CardLayers { media: Color; texts: TextItem[]; overlays: Overlay[] }

// ---------------------------------------------------------------- colours

/** Lightness 0..1, chroma, hue in radians (OKLCH): steps in it look even, whatever the brand's hue. */
type Lch = [l: number, c: number, h: number]

function toLch(hex: string): Lch {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(x, y), Math.atan2(y, x)]
}

/** The nearest colour a screen has: less colourful, not of another hue. */
function hex([lightness, chroma, hue]: Lch): string {
  const L = Math.min(1, Math.max(0, lightness))
  for (let c = chroma; ; c = Math.max(0, c - 0.005)) {
    const [x, y] = [c * Math.cos(hue), c * Math.sin(hue)]
    const l = (L + 0.3963377774 * x + 0.2158037573 * y) ** 3
    const m = (L - 0.1055613458 * x - 0.0638541728 * y) ** 3
    const s = (L - 0.0894841775 * x - 1.291485548 * y) ** 3
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
    if (c > 0 && rgb.some((v) => v < -0.0005 || v > 1.0005)) continue
    return `#${rgb.map((v) => {
      const on = Math.min(1, Math.max(0, v))
      return Math.round((on <= 0.0031308 ? on * 12.92 : 1.055 * on ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0')
    }).join('')}`
  }
}

/** A little over the 4.5 that small text asks for, as a gradient's middle can be darker than both its ends. */
const CONTRAST = 4.8
const reads = (color: string, on: readonly string[]) => on.every((ground) => contrastRatio(color, ground) >= CONTRAST)

interface Palette {
  ground: Color
  /** Quiet shapes, each further from the ground. Every text can be read on them and on the ground. */
  tones: [string, string, string]
  ink: string
  muted: string
  /** Bright, for shapes and boxes; `onAccent` is read on it. */
  accent: string
  /** Where a shape in the accent runs to. */
  glow: string
  onAccent: string
  /** The accent where it is text on the ground. */
  accentInk: string
}

const DEFAULT_COLORS = ['#2340f0', '#ffd23f']
/** Below this a colour is a grey. */
const GREY = 0.035

function palette(look: CardLook, bold: boolean): Palette {
  const given = look.colors.map((color) => color.trim().toLowerCase()).filter((color) => /^#[0-9a-f]{6}$/.test(color))
  const brand = (given.length ? given : DEFAULT_COLORS).map(toLch)
  const main = brand.find(([, c]) => c > GREY)
  const [, chroma, hue]: Lch = main ?? [0, 0, 0]
  const far = ([l, c, h]: Lch) => c > GREY && (Math.abs(Math.atan2(Math.sin(h - hue), Math.cos(h - hue))) > 0.5 || Math.abs(l - main![0]) > 0.25)
  const second = main && brand.find((color) => color !== main && far(color))

  // A brand of only black and white is bold on paper; every other one on its own colour.
  const base = look.calm ? 0.24 : !bold ? 0.23 : main ? main[0] : 0.93
  const dark = base < 0.63
  const l = bold && !look.calm ? (dark ? Math.min(base, 0.5) : Math.max(base, 0.67)) : base
  const c = look.calm ? Math.min(chroma, 0.018) : bold ? chroma : Math.min(chroma, 0.085)
  // Away from the ink where there is room, so that shapes never cost a text its contrast.
  const step = bold && !look.calm ? (dark ? -0.055 : l > 0.88 ? -0.035 : 0.04) : 0.05
  const tone = (n: number) => hex([l + step * n, c * (bold ? 1 - 0.1 * n : 1 + 0.25 * n), hue])

  const inkOn = (grounds: string[]) => [hex([0.985, 0.006, hue]), hex([0.17, Math.min(chroma, 0.04), hue]), '#ffffff', '#000000'].find((color) => reads(color, grounds))
  const surfaces = [0, 0.5, 1, 2, 3].map(tone)
  const ink = inkOn(surfaces) ?? (dark ? '#ffffff' : '#000000')
  const towards = dark ? 0.02 : -0.02
  const readable = ([from, chromaOf, hueOf]: Lch): string => {
    for (let at = from; at > 0.1 && at < 0.99; at += towards) {
      const color = hex([at, chromaOf, hueOf])
      if (reads(color, surfaces)) return color
    }
    return ink
  }

  const accent: Lch = look.calm ? [0.86, Math.min(chroma, 0.03), hue]
    : second ? second
      : !main ? [dark ? 0.97 : 0.2, 0, 0]
        : !bold ? main : dark ? [0.88, Math.min(chroma, 0.13), hue] : [0.32, Math.min(chroma, 0.12), hue]
  // A colour as light as the ground would be lost on it.
  const seen: Lch = contrastRatio(hex(accent), tone(0)) >= 2.2 ? accent : [dark ? 0.85 : 0.36, accent[1], accent[2]]
  const accentHex = hex(seen)
  return {
    ground: { kind: 'color', color: tone(0), to: tone(look.calm ? 0.5 : 1) },
    tones: [tone(1), tone(2), tone(3)],
    ink,
    muted: readable([dark ? 0.74 : 0.42, Math.min(chroma, look.calm ? 0.02 : 0.05), hue]),
    accent: accentHex,
    glow: hex([seen[0] - 0.09, seen[1] * 1.1, seen[2] - 0.3]),
    onAccent: ['#ffffff', '#101014'].sort((a, b) => contrastRatio(b, accentHex) - contrastRatio(a, accentHex))[0],
    accentInk: readable(seen),
  }
}

/** The colours of the frame a wide photo stands in: the brand's, quiet and dark enough for a white title. */
export function frameLook(look: CardLook): { color: string; to: string; accent: string } {
  const { ground, accent } = palette({ ...look, variant: 0 }, false)
  return { color: ground.color, to: ground.to ?? ground.color, accent }
}

// ---------------------------------------------------------------- letters

/** Widths of Inter 800 in hundredths of the letter size, rounded up; everything else counts as an "o". */
const WIDTHS: Record<string, string> = {
  24: ' ', 32: 'Iijl', 36: '!\',.:;·', 40: '()/[]t|', 44: 'fr', 48: '-1', 60: '"*7?FJLacksxz', 68: '#$3689BPRSTZ×', 72: '&+4<=>~',
  76: 'CDGHKUY', 80: 'ANOQVX', 88: 'w', 96: 'Mm', 104: '%@—…', 108: 'W',
}
const ADVANCE = new Map(Object.entries(WIDTHS).flatMap(([width, letters]) => [...letters].map((letter) => [letter, Number(width) / 100] as const)))
/** Fonts much wider than Inter 800, measured over the 500 most used. Others are at most 1.16 as wide. */
const WIDE: Record<string, number> = {
  'Press Start 2P': 2, 'Rubik Mono One': 1.7, Syncopate: 1.7, Syne: 1.65, 'Lexend Peta': 1.6, 'Lexend Mega': 1.55, 'Gravitas One': 1.5,
  'Lexend Giga': 1.5, 'Major Mono Display': 1.5, Shojumaru: 1.45, 'Alien Block': 1.45, Michroma: 1.4, Monoton: 1.4, Unbounded: 1.35,
  'Rammetto One': 1.35, Ultra: 1.35, Bungee: 1.35, 'Science Gothic': 1.35, 'Dela Gothic One': 1.3, 'Bowlby One': 1.3, Cinzel: 1.25,
  Lemonada: 1.25, 'Space Mono': 1.25, Audiowide: 1.25, Orbitron: 1.25,
}

/** `leading`: how much more room its lines need than Inter's. */
interface Face { font: string; weight: number; wide: number; tracking: number; leading: number }
const SMALL: Face = { font: 'Inter', weight: 600, wide: 1, tracking: 0, leading: 1 }
const face = (font: string | undefined): Face => {
  const own = font && font !== 'Inter' ? googleFontOf(font) : undefined
  return own ? { font: own.name, weight: 800, wide: WIDE[own.name] ?? 1.16, tracking: 0, leading: 1.12 } : { font: 'Inter', weight: 800, wide: 1, tracking: -0.035, leading: 1 }
}
const widthOf = (text: string, { wide, tracking }: Face) => [...text].reduce((sum, letter) => sum + (ADVANCE.get(letter) ?? 0.64) * wide + tracking, 0)

/** The lines of a text no wider than `most` (in letter sizes), or null when a word alone is wider. */
function wrap(text: string, most: number, type: Face): string[] | null {
  const lines: string[] = []
  // A range of prices may go on after its dash. Marks written apart from their word never start a line.
  for (const word of text.trim().replace(/\s+(?=[.,;:!?…)\]”’%–—]+(?:\s|$))/g, '\u00a0').split(/(?!\u00a0)\s+|(?<=\d[–-])(?=\S)/)) {
    if (widthOf(word, type) > most) return null
    const last = lines.at(-1)
    const joined = last === undefined ? word : /\d[–-]$/.test(last) && /\d[–-]\S/.test(text) ? last + word : `${last} ${word}`
    if (last !== undefined && widthOf(joined, type) <= most) lines[lines.length - 1] = joined
    else lines.push(word)
  }
  return lines
}

const longest = (lines: string[], type: Face) => Math.max(...lines.map((line) => widthOf(line, type)))

/** `height` counts the air the engine keeps around letters, so blocks set under each other by it are never moved. */
interface Block { text: string; size: number; height: number; type: Face; lineHeight: number }
const heightOf = (lines: number, size: number, lineHeight: number, boxed = false) => size * (lines * lineHeight + (boxed ? 0.38 : 0.14))

/** The text as large as the space lets it be, with its lines about as long as each other. */
function fit(text: string, type: Face, { width, height, size: largest, lineHeight: asked = 1, boxed }: { width: number; height: number; size: number; lineHeight?: number; boxed?: boolean }): Block {
  const lineHeight = asked * type.leading
  for (let size = largest; ; size *= 0.96) {
    let lines = wrap(text, width / size - (boxed ? 0.7 : 0), type)
    if (size > 0.02 && (!lines || heightOf(lines.length, size, lineHeight, boxed) > height + 1e-6)) continue
    lines ??= [text]
    for (let most = width / size; lines.length > 1; most *= 0.97) {
      const even = wrap(text, most, type)
      if (!even || even.length > lines.length) break
      if (longest(even, type) < longest(lines, type) * 0.92) lines = even
    }
    return { text: lines.join('\n'), size, height: text.trim() ? heightOf(lines.length, size, lineHeight, boxed) : 0, type, lineHeight }
  }
}

// ---------------------------------------------------------------- the stage

/** From shares of the width to shares of the height, in 9:16. */
const DOWN = 1080 / 1920
const LEFT = 0.08
const WIDTH = 0.84
/** Between the credit and the subtitles. */
const TOP = 0.32
const BOTTOM = 0.945
const ROOM = BOTTOM - TOP

interface Move { x?: number; y?: number; scale?: number; rotation?: number }
interface Shape { x: number; y: number; width: number; height: number; color: string; flat?: true; radius?: number; rotation?: number; from?: Move; drift: Move; delay?: number }

interface Stage {
  look: CardLook
  type: Face
  colors: Palette
  /**
   * `top` and `x` in shares of the width. `beat` orders what comes in: the lowest is there as the scene starts, every
   * other one comes as the voice says `cue` (by default its own words).
   */
  write(block: Block, at: { top: number; x?: number; align?: TextStyle['align']; color?: string; beat?: number; cue?: string; enter?: Anim; rotation?: number; box?: string }): void
  draw(shape: Shape): void
}

/** The scene a card is for, and what the voice says in it (times as in the video). `overMs`: how long the next one takes to come in. */
export interface CardSpan { startMs: number; durationMs: number; overMs?: number; words?: readonly CaptionWord[] }

/** Nothing on a card stands longer than this without something coming in or moving on its own (owner's rule). */
const STILL_MOST_MS = 3500
const PULSE_MS = 650

const said = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** When the voice first says one of these words, from the start of the scene; null when it says none. */
function heardAt(text: string, { startMs, words = [] }: CardSpan): number | null {
  const wanted = new Set(text.split(/\s+/).map(said).filter((word) => contentWords(word).length && word !== 'dari' && word !== 'from'))
  const found = words.find((word) => wanted.has(said(word.text)))
  return found ? Math.max(0, found.startMs - startMs - 120) : null
}

interface Writing { block: Block; beat: number; cue: string; enter: Anim; item: Omit<TextItem, 'id' | 'startMs' | 'durationMs' | 'enter'>; at: number }
interface Drawing { shape: Shape; color: string; to?: string }

/** When each text comes in: in the order of their beats, on their words where the voice says them. */
function timed(writings: Writing[], span: CardSpan) {
  let last = 0
  ;[...writings].sort((a, b) => a.beat - b.beat).forEach((one, n) => {
    if (!n || one.beat < 0.1) return
    const heard = heardAt(one.cue, span) ?? Math.min(2600, span.durationMs * 0.5) * one.beat
    // In a very short scene everything is in by the middle, or it could not be read.
    const earliest = Math.max(last, Math.min(450, span.durationMs * 0.3))
    const latest = Math.max(earliest, span.durationMs * (span.durationMs < 3000 ? 0.5 : 0.65))
    one.at = last = Math.round(Math.min(Math.max(heard, earliest), latest, last + STILL_MOST_MS))
  })
}

/** Where a long scene would stand still: the moments something moves again, on the start of a word where one is near. */
function againAt(entries: readonly number[], span: CardSpan): number[] {
  const marks = [...new Set([0, ...entries, span.durationMs])].sort((a, b) => a - b)
  const starts = (span.words ?? []).map((word) => word.startMs - span.startMs)
  return marks.slice(1).flatMap((end, n) => {
    const from = marks[n]
    const parts = Math.ceil((end - from) / STILL_MOST_MS)
    return Array.from({ length: parts - 1 }, (_, i) => {
      const even = from + ((end - from) * (i + 1)) / parts
      const near = starts.filter((start) => Math.abs(start - even) <= 250).sort((a, b) => Math.abs(a - even) - Math.abs(b - even))[0]
      return Math.round(near ?? even)
    })
  })
}

function stage(span: CardSpan, look: CardLook, bold: boolean): Stage & { finish(): CardLayers } {
  const colors = palette(look, bold)
  const { startMs, durationMs, overMs = 0 } = span
  const total = durationMs + overMs
  // The first card of a video is its cover: whole from the very first frame.
  const opening = startMs === 0
  const writings: Writing[] = []
  const drawings: Drawing[] = []

  /**
   * The words go as the next scene starts to show, so its title never lies over them. The ornaments stay
   * longer: they are low in the frame, and without them the change would pass over an empty screen.
   */
  const leaving = (from: number, until = 0.15): Keyframe[] => (overMs
    ? [{ atMs: durationMs - 200 - from, ease: 'linear', opacity: 1 }, { atMs: Math.round(durationMs + overMs * until) - from, ease: 'linear', opacity: 0 }]
    : [])

  function texts(again: readonly number[]): TextItem[] {
    // Something that is already there beats again: the largest words.
    const pulses = new Map<Writing, number[]>()
    for (const at of again) {
      const hero = writings.filter((one) => one.at + 350 <= at && said(one.block.text)).sort((a, b) => b.block.size - a.block.size)[0]
      if (hero) pulses.set(hero, [...pulses.get(hero) ?? [], at])
    }
    // It dips and comes back: a text that grew instead would push past the edge of the frame.
    const low = look.calm ? 0.96 : 0.92
    return writings.map((one) => {
      const beats = (pulses.get(one) ?? []).flatMap((at): Keyframe[] => [
        { atMs: at - one.at, ease: 'out', scale: 1 }, { atMs: at - one.at + PULSE_MS * 0.4, ease: 'inOut', scale: low }, { atMs: at - one.at + PULSE_MS, ease: 'linear', scale: 1 },
      ])
      const there = opening && one.at === 0
      return newText(one.item.text, startMs + one.at, total - one.at, { ...one.item, enter: there ? 'none' : one.enter, keyframes: [...beats, ...leaving(one.at)] })
    })
  }

  function overlays(again: readonly number[]): Overlay[] {
    return drawings.map(({ shape: { x, y, width, height, radius = 0, rotation = 0, from = {}, drift, delay = 0 }, color, to }) => {
      // A corner is at most half the width of the frame, so a larger disc is a scaled one.
      const grown = Math.max(1, radius * 2)
      const at = (move: Move) => ({
        x: x + (move.x ?? 0), y: (y + (move.y ?? 0)) * DOWN, scale: grown * (move.scale ?? 1), rotation: rotation + (move.rotation ?? 0),
      })
      const calm = look.calm ? 0.35 : 1
      const rest = at({})
      const end = at({ x: (drift.x ?? 0) * calm, y: (drift.y ?? 0) * calm, scale: 1 + ((drift.scale ?? 1) - 1) * calm, rotation: (drift.rotation ?? 0) * calm })
      const settled = look.calm || opening ? 0 : Math.round(Math.min(900 + delay, durationMs * 0.4))
      // Each time something beats, the ornaments step on and the next time back. A panel behind the words stays put.
      const ornament = Object.keys(drift).length ? 1 : 0
      const step = { scale: grown * 0.07 * calm * ornament, rotation: drift.rotation && !look.calm ? 5 : 0, y: -0.025 * calm * ornament }
      const place = (ms: number, stepped: number) => {
        const t = clamp01((ms - settled) / Math.max(1, total - settled))
        const on = (a: number, b: number) => a + (b - a) * t
        return {
          x: on(rest.x, end.x), y: on(rest.y, end.y) + step.y * stepped,
          scale: on(rest.scale, end.scale) + step.scale * stepped, rotation: on(rest.rotation, end.rotation) + step.rotation * stepped,
        }
      }
      let stepped = 0
      const keyframes: Keyframe[] = settled
        ? [{ atMs: 0, ease: 'out', ...at(from) }, { atMs: settled, ease: 'linear', ...rest }]
        : [{ atMs: 0, ease: 'linear', ...rest }]
      for (const beat of again.filter((ms) => ms > settled && ms + PULSE_MS < total)) {
        keyframes.push({ atMs: beat, ease: 'out', ...place(beat, stepped) })
        stepped = 1 - stepped
        keyframes.push({ atMs: beat + PULSE_MS, ease: 'linear', ...place(beat + PULSE_MS, stepped) })
      }
      keyframes.push({ atMs: total, ease: 'linear', ...place(total, stepped) })
      return newOverlay({ kind: 'color', color, ...(to && { to }) }, startMs, total, {
        transform: { ...rest, opacity: 1 }, keyframes: [...keyframes, ...leaving(0, ornament ? 0.6 : 0.15)].sort((a, b) => a.atMs - b.atMs), card: true,
        // Moving shapes come from outside the frame: half-seen they would be muddy.
        enter: look.calm && !opening ? 'fade' : 'none', exit: 'none',
        width: width / grown, height: (height / grown) * DOWN, radius: radius / grown,
      })
    })
  }

  return {
    look, colors, type: face(look.font),
    write(block, { top, x = LEFT, align = 'left', color = colors.ink, beat = 0, cue = block.text, enter = 'slideUp', rotation = 0, box }) {
      const { text, size, height, type, lineHeight } = block
      if (!text.trim()) return
      // Wider than the letters should need, so a font wider than expected does not break a word.
      const width = 0.96
      writings.push({
        block, beat, cue, at: 0, enter: look.calm ? 'fade' : enter,
        item: {
          text, transform: { x: align === 'left' ? x + width / 2 + (box ? size * 0.35 : 0) : x, y: (top + height / 2) * DOWN, scale: 1, rotation, opacity: 1 },
          width, exit: 'none', keyframes: [], card: true,
          style: {
            ...TEXT_STYLE, font: type.font, weight: type.weight, size, align, color, lineHeight, letterSpacing: type.tracking,
            shadow: false, stroke: null, box: box ? { color: box, opacity: 1, radius: 0.018 } : null,
          },
        },
      })
    },
    draw(shape) {
      const loud = shape.color === colors.accent
      drawings.push({ shape, color: loud && look.calm ? colors.tones[2] : shape.color, ...(loud && !shape.flat && !look.calm && { to: colors.glow }) })
    },
    finish() {
      timed(writings, span)
      const again = againAt(writings.map((one) => one.at), span)
      return { media: colors.ground, texts: texts(again), overlays: overlays(again) }
    },
  }
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))

const disc = (x: number, y: number, size: number, color: string, more: Omit<Shape, 'x' | 'y' | 'width' | 'height' | 'color' | 'radius'>): Shape =>
  ({ x, y, width: size, height: size, radius: size / 2, color, ...more })

// ---------------------------------------------------------------- the shapes behind

/** A sun of rings coming up out of the lower edge. */
function sunrise({ draw, colors }: Stage, x: number) {
  const { tones, accent } = colors
  ;[1.75, 1.25, 0.78].forEach((size, n) => draw(disc(x, 1.75, size, [tones[0], tones[1], accent][n], {
    from: { y: 1.05 - n * 0.2 }, delay: n * 160, drift: { y: -0.05 * (n + 1), scale: 1.1 },
  })))
}

/** Slanted beams that slide past each other. */
function beams({ draw, colors }: Stage) {
  const { tones, accent } = colors
  ;([[0.05, 1.42, 0.3, tones[0], 0.22], [0.5, 1.52, 0.24, tones[1], -0.26], [0.3, 1.78, 0.17, accent, 0.3]] as const).forEach(([x, y, height, color, by], n) => draw({
    x, y, width: 2.4, height, color, rotation: -24, from: { x: by > 0 ? -2 : 2, y: by > 0 ? 0.89 : -0.89 }, delay: n * 130, drift: { x: by, y: -by * 0.445 },
  }))
}

/** Chevrons that all point and move one way: down or up is read before any word. */
function chevrons({ draw, colors }: Stage, direction: 'naik' | 'turun', x: number, size: number, trail: string[]) {
  const way = direction === 'naik' ? -1 : 1
  const arm = size * 0.62
  const thick = size * 0.17
  // The bright one leads, and stays between the subtitles and the lower edge. All come from below, never through the words.
  const half = arm * 0.3536 + thick * 0.15
  const lead = way > 0 ? 1.74 - half - 0.11 : 1.18 + half + 0.11
  ;[colors.accent, ...trail].forEach((color, behind) => {
    const y = lead - way * behind * size * 0.28
    for (const side of [-1, 1]) draw({
      x: x + side * (arm - thick) * 0.3536, y, width: arm, height: thick, radius: thick / 2, rotation: side * way * -45, color, flat: true,
      from: { y: 1 }, delay: behind * 130, drift: { y: way * (0.11 - 0.03 * behind) },
    })
  })
}

/** Doorways within each other. */
function arches({ draw, colors }: Stage) {
  const { tones, accent } = colors
  ;([[1.04, 1.02, tones[0]], [0.7, 1.22, tones[1]], [0.36, 1.42, accent]] as const).forEach(([width, top, color], n) => draw({
    x: 0.3, y: top + 0.7, width, height: 1.4, radius: width / 2, color, from: { y: 0.85 }, delay: n * 150, drift: { x: 0.07 * n, y: -0.04 - 0.04 * n },
  }))
}

// ---------------------------------------------------------------- the cards

const FROM: Record<CardLook['locale'], string> = { id: 'dari', en: 'from' }
const ARROW = { naik: '↑', turun: '↓' }
type Of<K extends ReelCard['kind']> = Extract<ReelCard, { kind: K }>

function angka(on: Stage, { value, label }: Of<'angka'>, second: boolean) {
  const small = fit(label, SMALL, { width: WIDTH, height: 0.24, size: 0.07, lineHeight: 1.2 })
  const big = fit(value, on.type, { width: WIDTH, height: ROOM - small.height - 0.02, size: 0.5, lineHeight: 0.86 })
  const spare = (ROOM - small.height - big.height - 0.02) / 2
  if (second) {
    beams(on)
    on.write(small, { top: TOP + spare })
    on.write(big, { top: TOP + spare + small.height + 0.02, color: on.colors.accentInk, enter: 'slideRight', beat: 0.08 })
  } else {
    sunrise(on, 0.74)
    on.write(big, { top: TOP + spare, enter: 'pop' })
    on.write(small, { top: TOP + spare + big.height + 0.02, beat: 0.15 })
  }
}

function perbandingan(on: Stage, { rows }: Of<'perbandingan'>, second: boolean) {
  const was = FROM[on.look.locale]
  const { colors } = on
  const arrow = (direction: 'naik' | 'turun', size: number): [Block, Anim] =>
    [{ text: ARROW[direction], size, height: heightOf(1, size, 1), type: { ...SMALL, weight: 800 }, lineHeight: 1 }, direction === 'naik' ? 'slideUp' : 'slideDown']
  if (rows.length === 1) {
    const [{ label, from, to, direction }] = rows
    chevrons(on, direction, second ? 0.7 : 0.5, second ? 1 : 0.78, second ? [colors.tones[1]] : [colors.tones[1], colors.tones[0]])
    const [sign, enter] = arrow(direction, 0.26)
    const side = { width: WIDTH - 0.25, height: 0.16, lineHeight: 1.2 }
    const name = fit(label, SMALL, { ...side, size: 0.07 })
    const before = fit(`${was} ${from}`, SMALL, { ...side, size: 0.075 })
    const after = fit(to, on.type, { width: WIDTH, height: 0.27, size: 0.24, lineHeight: 0.95, boxed: second })
    const above = Math.max(sign.height, name.height + before.height)
    const top = TOP + (ROOM - above - after.height - 0.03) / 2
    const beside = top + (above - name.height - before.height) / 2
    on.write(name, { top: beside, x: second ? LEFT + 0.25 : LEFT })
    on.write(before, { top: beside + name.height, x: second ? LEFT + 0.25 : LEFT, color: colors.muted, beat: 0.1 })
    on.write(sign, { top: top + (above - sign.height) / 2, x: second ? LEFT - 0.02 : 0.71, color: colors.accentInk, enter, beat: 0.25, cue: after.text })
    on.write(after, { top: top + above + 0.03, beat: 0.25, enter: 'pop', ...(second && { box: colors.accent, color: colors.onAccent }) })
    return
  }
  const wide = second ? 0.38 : 0.65
  const type = { width: wide, height: 0.08, lineHeight: 1.2 }
  // The same sizes in both rows, or the longer price would look like the smaller one.
  const even = (texts: string[], set: (text: string, size: number) => Block, largest: number) => {
    const size = Math.min(...texts.map((text) => set(text, largest).size))
    return texts.map((text) => set(text, size))
  }
  const names = even(rows.map((row) => row.label), (text, size) => fit(text, SMALL, { ...type, height: second ? 0.14 : 0.1, size }), 0.056)
  const before = even(rows.map((row) => `${was} ${row.from}`), (text, size) => fit(text, SMALL, { ...type, height: second ? 0.12 : 0.08, size }), 0.056)
  const after = even(rows.map((row) => row.to), (text, size) => fit(text, on.type, { width: wide, height: second ? 0.2 : ROOM / 2 - 0.012 - names[0].height - before[0].height, size, lineHeight: 0.95 }), 0.16)
  if (second) {
    on.draw({ x: 0.75, y: 0.9, width: 0.5, height: 1.9, color: colors.tones[1], from: { y: 1.9 }, drift: {} })
    rows.forEach((row, n) => {
      const x = 0.06 + n * 0.5
      chevrons(on, row.direction, 0.25 + n * 0.5, 0.46, [colors.tones[n + 1]])
      const [sign, enter] = arrow(row.direction, 0.2)
      const tallest = (blocks: Block[]) => Math.max(...blocks.map((block) => block.height))
      const steps = [TOP, TOP + tallest(names), TOP + tallest(names) + sign.height, TOP + tallest(names) + sign.height + tallest(before)]
      on.write(names[n], { top: steps[0], x, beat: n * 0.45 })
      on.write(sign, { top: steps[1], x: x - 0.015, color: colors.accentInk, enter, beat: n * 0.45 + 0.1, cue: before[n].text })
      on.write(before[n], { top: steps[2], x, color: colors.muted, beat: n * 0.45 + 0.1 })
      on.write(after[n], { top: steps[3], x, beat: n * 0.45 + 0.2 })
    })
    return
  }
  const middle = TOP + ROOM / 2
  on.draw({ x: 0.5, y: (middle + 1.9) / 2, width: 1.2, height: 1.9 - middle, color: colors.tones[1], from: { y: 0.9 }, drift: {} })
  on.draw({ x: 0.5, y: 1.74, width: 2, height: 0.5, color: colors.accent, rotation: -14, from: { y: 0.7, rotation: 20 }, delay: 200, drift: { y: -0.08, rotation: 9 } })
  rows.forEach((row, n) => {
    const tall = names[n].height + before[n].height + after[n].height
    const top = (n ? middle + 0.012 : TOP) + (ROOM / 2 - 0.012 - tall) / 2
    on.write(names[n], { top, beat: n * 0.45 })
    on.write(before[n], { top: top + names[n].height, color: colors.muted, beat: n * 0.45 + 0.1 })
    on.write(after[n], { top: top + names[n].height + before[n].height, beat: n * 0.45 + 0.2 })
    const [sign, enter] = arrow(row.direction, 0.21)
    on.write(sign, { top: top + (tall - sign.height) / 2, x: 0.755, color: colors.accentInk, enter, beat: n * 0.45 + 0.2, cue: after[n].text })
  })
}

function nama(on: Stage, { name, note }: Of<'nama'>, second: boolean) {
  const { colors } = on
  const small = fit(note, SMALL, { width: second ? 0.7 : WIDTH, height: 0.2, size: 0.066, lineHeight: 1.2 })
  if (second) {
    on.draw(disc(0.5, 0.68, 1.5, colors.tones[0], { from: { scale: 0.05 }, drift: { scale: 1.12 } }))
    on.draw(disc(0.5, 0.68, 1.06, colors.tones[1], { from: { scale: 0.05 }, delay: 120, drift: { scale: 1.08 } }))
    on.draw(disc(0.16, 1.3, 0.2, colors.accent, { from: { x: -0.5 }, delay: 260, drift: { x: 0.34, y: 0.1 } }))
    const big = fit(name, on.type, { width: 0.8, height: 0.4, size: 0.2, lineHeight: 0.98 })
    const top = TOP + (ROOM - big.height - small.height - 0.04) / 2
    on.write(big, { top, x: 0.5, align: 'center', enter: 'pop' })
    on.write(small, { top: top + big.height + 0.04, x: 0.5, align: 'center', color: colors.muted, beat: 0.2 })
  } else {
    arches(on)
    const big = fit(name, on.type, { width: WIDTH, height: ROOM - small.height - 0.03, size: 0.25, lineHeight: 0.95 })
    on.write(big, { top: TOP })
    on.write(small, { top: TOP + big.height + 0.02, color: colors.muted, beat: 0.2 })
  }
}

function daftar(on: Stage, { title, items }: Of<'daftar'>, second: boolean) {
  const { colors } = on
  const head = fit(title, on.type, { width: WIDTH, height: items.join('').length > 110 ? 0.15 : 0.22, size: 0.12, lineHeight: 1 })
  const room = ROOM - head.height - 0.025
  const gap = 0.014
  const indent = second ? 0 : 0.1
  // One size for all of them: the largest at which they fit together.
  let size = 0.075
  let blocks: Block[]
  do {
    size *= 0.97
    blocks = items.map((item) => fit(item, SMALL, { width: WIDTH - indent, height: size * 4, size, lineHeight: 1.2, boxed: second }))
  } while (size > 0.03 && blocks.reduce((sum, block) => sum + block.height + gap, -gap) > room)
  if (second) on.draw({ x: 0.7, y: 1.72, width: 1, height: 1, radius: 0.12, color: colors.tones[1], rotation: 12, from: { y: 1, rotation: 30 }, drift: { rotation: -14, y: -0.1 } })
  if (second) on.draw({ x: 0.72, y: 1.8, width: 0.72, height: 0.72, radius: 0.1, color: colors.accent, rotation: 24, from: { y: 0.8, rotation: 40 }, delay: 150, drift: { rotation: 22, y: -0.06 } })
  else ([[0.34, 1.26, 1.1, 0], [0.74, 1.45, 0.9, 1], [0.3, 1.64, 0.8, 2]] as const).forEach(([x, y, width, n]) => on.draw({
    x, y, width, height: 0.16, radius: 0.08, color: [colors.tones[1], colors.tones[2], colors.accent][n], from: { x: n % 2 ? 1.2 : -1.2 }, delay: n * 130, drift: { x: n % 2 ? -0.25 : 0.25 },
  }))
  on.write(head, { top: TOP })
  let top = TOP + head.height + 0.025
  blocks.forEach((block, n) => {
    const beat = 0.15 + (0.85 * n) / items.length
    if (second) on.write(block, { top, beat, color: n ? colors.ink : colors.onAccent, box: n ? colors.tones[2] : colors.accent, enter: 'slideLeft' })
    else {
      on.write({ ...block, text: String(n + 1), type: { ...SMALL, weight: 800 }, height: heightOf(1, size, 1.2) }, { top, color: colors.accentInk, beat, cue: block.text })
      on.write(block, { top, x: LEFT + indent, beat })
    }
    top += block.height + gap
  })
}

function kalimat(on: Stage, { text, accent }: Of<'kalimat'>, second: boolean) {
  const { colors } = on
  const at = accent.trim() ? text.toLowerCase().indexOf(accent.trim().toLowerCase()) : -1
  // Whole words: "Rp13 juta" marks all of "Rp13 jutaan".
  const from = at - /[\p{L}\p{N}]*$/u.exec(text.slice(0, Math.max(0, at)))![0].length
  const to = at + accent.trim().length + /^[\p{L}\p{N}]*/u.exec(text.slice(at + accent.trim().length))![0].length
  const parts = (at < 0 ? [text] : [text.slice(0, from), text.slice(from, to), text.slice(to)]).map((part) => part.trim())
  // A comma or a full stop after the marked words goes up to them: it never starts a line.
  for (let n = 1; n < parts.length; n++) {
    const marks = /^[.,;:!?…)\]”’%]+/.exec(parts[n])?.[0]
    const before = parts.slice(0, n).findLastIndex(Boolean)
    if (marks && before >= 0) {
      parts[before] += marks
      parts[n] = parts[n].slice(marks.length).trim()
    }
  }
  let size = 0.17
  let blocks: Block[]
  const gap = second ? 0 : 0.012
  const tall = () => blocks.reduce((sum, block) => sum + (block.height && block.height + gap), -gap)
  do {
    size *= 0.97
    blocks = parts.map((part, n) => fit(part, on.type, { width: WIDTH, height: 9, size, lineHeight: 1.04, boxed: !second && n === 1 }))
  } while (size > 0.03 && tall() > ROOM || blocks.some((block) => block.size < size * 0.99))
  if (second) on.draw(disc(0.5, 2.2, 1.8, colors.accent, { from: { y: 0.5 }, drift: { y: -0.16, scale: 1.06 } }))
  else {
    on.draw(disc(0.16, 1.5, 0.9, colors.tones[1], { from: { x: -0.65 }, drift: { x: 0.2 } }))
    on.draw(disc(0.86, 1.58, 0.62, colors.accent, { from: { x: 0.8 }, delay: 120, drift: { x: -0.26 } }))
  }
  let top = TOP + (ROOM - tall()) / 2
  blocks.forEach((block, n) => {
    const marked = at >= 0 && n === 1
    const beat = n * 0.18
    if (second) on.write(block, { top, x: 0.5, align: 'center', beat, color: marked ? colors.accentInk : colors.ink })
    else on.write(block, { top, beat, ...(marked && { color: colors.onAccent, box: colors.accent }) })
    if (block.height) top += block.height + gap
  })
}

/** The layers of one card, for the scene at `span`. */
export function reelCard(card: ReelCard, span: CardSpan, look: CardLook): CardLayers {
  const turn = ((Math.round(look.variant) % 4) + 4) % 4
  const second = turn % 2 === 1
  // Dark, bold, bold, dark: so each layout comes in both.
  const on = stage(span, look, turn === 1 || turn === 2)
  switch (card.kind) {
    case 'angka': angka(on, card, second); break
    case 'perbandingan': perbandingan(on, card, second); break
    case 'nama': nama(on, card, second); break
    case 'daftar': daftar(on, card, second); break
    case 'kalimat': kalimat(on, card, second); break
  }
  return on.finish()
}
