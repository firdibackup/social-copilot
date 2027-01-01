/**
 * The one description of a video project. The browser preview and the server render both draw from it, so what the
 * owner sees is what is rendered. Times are whole milliseconds on the project's timeline. Positions and sizes are
 * fractions of the canvas (0..1), rotation is in degrees. Pure types and constants: no DOM, no Node.
 */
import type { ShapeKind, StrokeDash } from '../shape-paths'
import type { FxKind, MoreTransition } from './engine/fx/catalogue'

export const VIDEO_DOC_VERSION = 1
export const VIDEO_FPS = 30
export const VIDEO_SIZES = {
  '9:16': { width: 1080, height: 1920 },
  '4:5': { width: 1080, height: 1350 },
  '1:1': { width: 1080, height: 1080 },
  '16:9': { width: 1920, height: 1080 },
} as const
export type VideoRatio = keyof typeof VIDEO_SIZES
/** What letter sizes, outlines and corner radii are fractions of: the shorter side, so a text is as big on a wide
 * frame as on a tall one. */
export const textUnit = (width: number, height: number) => Math.min(width, height)
export const VIDEO_MAX_MS = 180_000

export interface VideoDoc {
  version: typeof VIDEO_DOC_VERSION
  ratio: VideoRatio
  /** Shown behind everything. */
  background: string
  /** The main track, back to back. A transition overlaps a clip with the one before it. */
  clips: Clip[]
  /** Pictures, videos and stickers above the main track; later entries are drawn on top. */
  overlays: Overlay[]
  texts: TextItem[]
  captions: Captions
  audio: AudioItem[]
  /** Moments the owner marked in the timeline, in order. Never in the video. */
  markers?: number[]
}

export interface Transform { x: number; y: number; scale: number; rotation: number; opacity: number }
export interface Keyframe extends Partial<Transform> { atMs: number; ease: Ease }
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'hold'

export type Media =
  | { kind: 'image'; assetId: string }
  | { kind: 'video'; assetId: string; trimStartMs: number; speed: number; volume: number }
  /** With `to`, a gradient between the two colours that drifts slowly. */
  | { kind: 'color'; color: string; to?: string }
  | Component
  /** Has no picture: the look and effects of its layer change everything under it. Only on a layer. */
  | { kind: 'adjust' }

/**
 * Several items as one, with a timeline of its own that starts at 0. It plays like a video: from `trimStartMs` on,
 * at its own speed and volume. Its items lie on the whole frame as they would in the project.
 */
export interface Component extends Tracks { kind: 'group'; name: string; trimStartMs: number; speed: number; volume: number }
export type Tracks = Pick<VideoDoc, 'clips' | 'overlays' | 'texts' | 'audio'>
/** What has a time of its own. */
export type Played = Extract<Media, { trimStartMs: number }>
export const isPlayed = (media: Media): media is Played => media.kind === 'video' || media.kind === 'group'
/** The stored file a picture comes from, if it does. */
export const assetIdOf = (media: Media): string | undefined => ('assetId' in media ? media.assetId : undefined)
/** A component in a component in a component, and no further. */
export const MAX_DEPTH = 3

export type Motion = 'none' | 'zoomIn' | 'zoomOut' | 'panLeft' | 'panRight' | 'panUp' | 'panDown'
export type Transition =
  | 'none' | 'fade' | 'fadeBlack' | 'fadeWhite' | 'slideLeft' | 'slideRight' | 'slideUp' | 'slideDown'
  | 'pushLeft' | 'pushUp' | 'wipeLeft' | 'wipeUp' | 'zoom' | 'circle' | 'blur' | 'spin' | 'glitch'
  | MoreTransition

/** `amount` 0..1, `speed` 0..3 times its own. */
export interface FxUse { kind: FxKind; amount: number; speed: number }
/** Every slider of the fine adjustments, 0 = as shot. -1..1; `sharpen`, `denoise`, `grain`, `fade` and `hdr` 0..1. */
export type Adjust = Partial<Record<(typeof ADJUSTS)[number], number>>
export const ADJUSTS = [
  'exposure', 'brightness', 'contrast', 'saturation', 'temperature', 'tint', 'highlights', 'shadows', 'brilliance', 'hue',
  'hdr', 'sharpen', 'denoise', 'grain', 'fade', 'vignette',
] as const
export const MASK_SHAPES = ['ellipse', 'rect', 'linear', 'mirror', 'heart', 'star'] as const
/** Only the inside of a shape is seen. `x`/`y` are the way from the middle, sizes shares of the picture. */
export interface Mask { shape: (typeof MASK_SHAPES)[number]; x: number; y: number; width: number; height: number; rotation: number; feather: number; invert?: true }
/** Takes one colour out, as with a green screen. All 0..1. */
export interface ChromaKey { color: string; similarity: number; smooth: number; spill: number; shadow: number }
/** A lamp added to the picture; `dim` darkens what it does not reach. */
export interface Lamp { x: number; y: number; strength: number; width: number; color: string; dim: number }
/** The most effects one clip or layer has. */
export const MAX_FX = 4
/** What the shader of a clip or a layer does to it (`engine/fx`), after its look. */
export interface Effects { fx?: FxUse[]; adjust?: Adjust; mask?: Mask; key?: ChromaKey; lamp?: Lamp }
export const BLENDS = ['darken', 'multiply', 'color-burn', 'lighten', 'screen', 'lighter', 'overlay', 'soft-light', 'hard-light', 'difference'] as const
export type Blend = (typeof BLENDS)[number]

/** What is cut off a picture's sides, shares of its width and height. */
export interface Crop { left: number; top: number; right: number; bottom: number }

export interface Look {
  filter: 'none' | 'bw' | 'warm' | 'cool' | 'vivid' | 'vintage' | 'cinema'
  /** -100..100, 0 = as shot. */
  brightness: number
  contrast: number
  saturation: number
  /** 0..100, none without it. With a negative brightness: a photo as the background of a text card. */
  blur?: number
  /** One of the ready colour looks (`engine/grade-recipes.ts`), after the rest. */
  grade?: Grade
}
/** `amount` 0..100: how much of the look. */
export interface Grade { id: string; amount: number }

export interface Clip {
  id: string
  media: Media
  durationMs: number
  /** cover crops around `focus`; blur shows the whole picture over a blurred copy. */
  fit: 'cover' | 'contain' | 'blur'
  focus: { x: number; y: number }
  /** Extra zoom chosen by the owner, 1 = none. */
  zoom: number
  flipX: boolean
  flipY?: true
  motion: Motion
  /** The part of the camera motion this clip plays, 0..1. Set when a clip is split, so its halves move on as one. */
  motionSpan?: { from: number; to: number }
  /** How far a pan travels, in frame widths, without growing the picture; the usual short pan without it. */
  travel?: number
  /**
   * The picture large in a designed frame, on a ground of these colours, in place of filling the screen: `aspect` is
   * the frame's width over its height and `top` its upper edge in 9:16 (share of the height). Only with `fit: 'cover'`.
   * `plain`: only the picture on the ground, with no ornaments; older reels don't say and keep theirs. `film`: a film
   * that plays darkened and silent on the ground.
   */
  frame?: { color: string; to: string; accent: string; aspect: number; top: number; plain?: true; film?: Extract<Media, { kind: 'video' }> }
  look: Look
  effects?: Effects
  crop?: Crop
  /** Items with the same one are selected, moved and deleted together. */
  group?: string
  /** Into this clip from the one before; ignored on the first clip. */
  /** `noSliver`: a slide, push or wipe never shows just a thin strip of a picture, which reads as a line at the edge. */
  transition: { kind: Transition; durationMs: number; noSliver?: true }
  /** Who made it, for the credit line: "Foto: Nama / CC BY 4.0". '' when none is needed. */
  credit: string
  sourceUrl: string
  /** What is said in this scene while it has no voice yet, at most 400 characters. The engine ignores it; it goes once the voice is made. */
  line?: string
}

/** `card`: a layer of a designed card, laid out for 9:16; `engine/layout.ts` moves a card as one in another shape. */
/** `enterMs`, `exitMs`: without them `engine/anim.ts` picks the length. `loop` plays from start to end, once a second. */
/** `layer`: a higher one is drawn over a lower one, see `engine/layers.ts`. Without it the item keeps the order of its track. */
interface Timed { id: string; startMs: number; durationMs: number; transform: Transform; keyframes: Keyframe[]; enter: Anim; exit: Anim; card?: true; group?: string; enterMs?: number; exitMs?: number; loop?: Loop; layer?: number }
/** A `fly` crosses the whole frame, a `slide` a few steps of it. */
export type Anim = 'none' | 'fade' | 'pop' | 'slideUp' | 'slideDown' | 'slideLeft' | 'slideRight' | 'typewriter' | 'bounce'
  | 'flyUp' | 'flyDown' | 'flyLeft' | 'flyRight' | 'zoomIn' | 'zoomOut' | 'spin' | 'spring' | 'blur' | 'wipe' | 'glitch'
export const LOOPS = ['pulse', 'sway', 'float', 'shake', 'rotate', 'blink', 'heartbeat'] as const
export type Loop = (typeof LOOPS)[number]

export interface Overlay extends Timed { media: Media; width: number; height: number; radius: number; look: Look; effects?: Effects; blend?: Blend; crop?: Crop; shape?: Shape }

/**
 * What a colour layer is drawn as in place of a rectangle; the layer's `radius` rounds the corners of a `rect`. `line`
 * is its outline, or the whole of an arrow or a line, which has the colour of the layer. `width` is a share of `textUnit`.
 */
export interface Shape { kind: ShapeKind; /** Only the outline. */ hollow?: true; line?: { width: number; color?: string; dash?: StrokeDash } }

export interface TextStyle {
  font: string
  /** Fraction of `textUnit`, as are the outline's width and the box's radius. */
  size: number
  weight: number
  italic: boolean
  uppercase: boolean
  align: 'left' | 'center' | 'right'
  color: string
  stroke: { color: string; width: number } | null
  shadow: boolean
  /** `auto`: a soft shade as strong as the picture behind it needs; false: always `opacity`. Older projects don't say, see `isAutoShade`. */
  box: { color: string; opacity: number; radius: number; auto?: boolean; /** A speech bubble or tag in place of the box. */ shape?: Bubble } | null
  lineHeight: number
  letterSpacing: number
  /** The letters run from `color` at the top to this at the bottom. */
  gradient?: string
  /** A light in this colour around the letters. */
  glow?: string
  /** What the word being said does. A text item shares its length between its words; subtitles have `Captions.preset`. */
  word?: { fx: WordFx; color: string }
}
export const BUBBLES = ['round', 'square', 'oval', 'think', 'shout', 'whisper', 'note', 'tag'] as const
export type Bubble = (typeof BUBBLES)[number]
export const WORD_FX = ['color', 'mark', 'grow', 'underline', 'sing', 'reveal', 'single', 'shine', 'dim'] as const
export type WordFx = (typeof WORD_FX)[number]
/** `pinned`: the owner put it where it is, so `engine/layout.ts` leaves it there in every shape. */
/** `title`: a scene's title on screen, which gives way to a subtitle that says the same (see `titleWindow`). */
/** `icon`: a drawn shape of `icons.ts` in place of the letters, `size` large and in the style's colours; `text` is its name. */
export interface TextItem extends Timed { text: string; width: number; style: TextStyle; pinned?: true; title?: true; icon?: string }

/**
 * `glue`: stays on the same subtitle page and line as the next word, as the two halves of a name do.
 * `end`: no subtitle goes on past this word, as at the end of a spoken line that has no full stop.
 * `key`: the word its page is about, set largest by the super styles. `card`: its page stands on a white card.
 * Where the script marks none, `engine/supers.ts` picks them.
 */
export interface CaptionWord { text: string; startMs: number; endMs: number; glue?: true; end?: true; key?: true; card?: true }
/** Styles in which the spoken words are the picture's only text, big and in the middle. */
export const SUPER_STYLES = ['tegas', 'cerita', 'kolase', 'label', 'bukti'] as const
export type SuperStyle = (typeof SUPER_STYLES)[number]
export const isSuper = (preset: unknown): preset is SuperStyle => SUPER_STYLES.some((style) => style === preset)
export type StyledPreset = 'plain' | WordFx
export const isStyled = (preset: Captions['preset']): preset is StyledPreset => preset === 'plain' || WORD_FX.some((fx) => fx === preset)
export interface Captions {
  on: boolean
  words: CaptionWord[]
  /** `plain` and the word effects are drawn by `engine/styled.ts`, with everything a `TextStyle` can say. */
  preset: 'karaoke' | 'box' | 'pop' | 'clean' | 'bold' | SuperStyle | StyledPreset
  style: TextStyle
  /** The word being spoken. */
  highlight: string
  /** Vertical centre, fraction of the height. */
  y: number
  wordsPerView: number
  /** At most two lines, evened out so no short word stands alone. Older projects don't have it and keep their lines. */
  tidy?: true
  /** How each page comes in, for the `StyledPreset`s. */
  enter?: Anim
  enterMs?: number
  /** As an item's. Without it they lie over everything but credits. */
  layer?: number
}

/** How a voice is made to sound, see engine/voice-fx.ts. */
export type VoiceEffect =
  | 'deep' | 'high' | 'monster' | 'robot' | 'echo' | 'hall' | 'phone' | 'megaphone' | 'radio' | 'underwater' | 'lofi' | 'electronic' | 'synth' | 'tremble' | 'chipmunk' | 'trickster' | 'elf'

export interface AudioItem {
  id: string
  group?: string
  role: 'voice' | 'music' | 'sfx'
  assetId: string
  startMs: number
  durationMs: number
  trimStartMs: number
  volume: number
  fadeInMs: number
  fadeOutMs: number
  /** Music steps down while a voice speaks. */
  duck: boolean
  /** Older projects don't have it: the sound as it was recorded. */
  effect?: VoiceEffect
  /** Set on a generated voice, so it can be made again from an edited line. */
  voice: {
    name: string
    text: string
    /** `text` with {shown|spoken} markers, when the voice was given another reading ("Rp2 juta" / "dua juta rupiah"). */
    say?: string
    ratePct: number
    clipId: string | null
  } | null
}
