/**
 * The brand's colours made fit for a reel: the quiet ground behind a framed photo or a scene without a picture. No bars,
 * discs or other shapes (owner's rule, 29 Dec 2026). Pure: no canvas, no network.
 */
import { contrastRatio } from '../template-brand'
import type { Media } from './doc'

export interface CardLook {
  /** The brand's colours, the main one first. */
  colors: string[]
  font?: string
  locale: 'id' | 'en'
  /** For news of a death or a disaster: muted, almost still, and never with a film behind it. */
  calm: boolean
  /** Any whole number. Two cards after each other with following numbers never look the same. */
  variant: number
  /** A film that plays behind the words, darkened. */
  film?: Film
}

export type Color = Extract<Media, { kind: 'color' }>
export type Film = Extract<Media, { kind: 'video' }>

/** The darkest a clip can be set: film shows at 40%. */
export const BACKDROP_BRIGHTNESS = -100
/** So even a white wall behind words is no lighter than this. */
const OVER_FILM = '#666666'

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
/** Large bold letters read at this contrast; over film the brand's colour keeps more of itself for it. */
export const LARGE_CONTRAST = 3.2
export const reads = (color: string, on: readonly string[], least = CONTRAST) => on.every((ground) => contrastRatio(color, ground) >= least)

export interface Palette {
  ground: Color
  ink: string
  muted: string
  /** For a box behind words; `onAccent` is read on it. */
  accent: string
  onAccent: string
  /** The accent where it is text on the ground, in large letters. */
  accentInk: string
}

const DEFAULT_COLORS = ['#2340f0', '#ffd23f']
/** Below this a colour is a grey. */
const GREY = 0.035

export function palette(look: CardLook, bold: boolean, overFilm = false): Palette {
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
  // Away from the ink where there is room, so that the gradient never costs a text its contrast.
  const step = bold && !look.calm ? (dark ? -0.055 : l > 0.88 ? -0.035 : 0.04) : 0.05
  const tone = (n: number) => hex([l + step * n, c * (bold ? 1 - 0.1 * n : 1 + 0.25 * n), hue])

  const inkOn = (grounds: string[]) => [hex([0.985, 0.006, hue]), hex([0.17, Math.min(chroma, 0.04), hue]), '#ffffff', '#000000'].find((color) => reads(color, grounds))
  const surfaces = overFilm ? ['#000000', OVER_FILM] : [0, 0.5, 1].map(tone)
  const ink = overFilm ? '#ffffff' : inkOn(surfaces) ?? (dark ? '#ffffff' : '#000000')
  const towards = dark ? 0.02 : -0.02
  const readable = ([from, chromaOf, hueOf]: Lch, least = CONTRAST): string => {
    for (let at = from; at > 0.1 && at < 0.99; at += towards) {
      const color = hex([at, chromaOf, hueOf])
      if (reads(color, surfaces, least)) return color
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
    ink,
    muted: readable([dark ? (overFilm ? 0.9 : 0.74) : 0.42, Math.min(chroma, look.calm ? 0.02 : 0.05), hue]),
    accent: accentHex,
    onAccent: ['#ffffff', '#101014'].sort((a, b) => contrastRatio(b, accentHex) - contrastRatio(a, accentHex))[0],
    accentInk: readable(seen, overFilm ? LARGE_CONTRAST : CONTRAST),
  }
}

/** The colours of the frame a wide photo stands in: the brand's, quiet and dark enough for a white title. */
export function frameLook(look: CardLook): { color: string; to: string; accent: string } {
  const { ground, accent } = palette({ ...look, variant: 0 }, false)
  return { color: ground.color, to: ground.to ?? ground.color, accent }
}
