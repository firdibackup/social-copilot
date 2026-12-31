import { isGoogleFont } from '../google-fonts'
import { isUuid } from '../params'
import { isLineKind, SHAPE_KINDS, STROKE_DASHES } from '../shape-paths'
import { FX_KINDS, MORE_TRANSITIONS } from './engine/fx/catalogue'
import { RECIPES } from './engine/grade-recipes'
import { ICON_IDS } from './engine/icons'
import {
  ADJUSTS, BLENDS, BUBBLES, LOOPS, MASK_SHAPES, MAX_DEPTH, MAX_FX, SUPER_STYLES, VIDEO_DOC_VERSION, VIDEO_MAX_MS, VIDEO_SIZES, WORD_FX,
  type Anim, type AudioItem, type Captions, type Clip, type Component, type Crop, type Ease, type Effects, type Keyframe, type Look, type Media, type Motion, type Overlay, type Shape,
  type TextItem, type TextStyle, type Tracks, type Transform, type Transition, type VideoDoc, type VideoRatio, type VoiceEffect,
} from './doc'
import { emptyDoc, newOverlay } from './defaults'
import { everyTracks } from './nested'
import { LINE_WIDTH } from './shapes'

/*
 * The document as it comes from a browser or an old row, read field by field: numbers inside their range, known
 * words only, unknown fields dropped. What passes here is safe to store and to hand to the render.
 */

export const TRANSITIONS: readonly Transition[] = [
  'none', 'fade', 'fadeBlack', 'fadeWhite', 'slideLeft', 'slideRight', 'slideUp', 'slideDown',
  'pushLeft', 'pushUp', 'wipeLeft', 'wipeUp', 'zoom', 'circle', 'blur', 'spin', 'glitch',
  ...MORE_TRANSITIONS,
]
export const MOTIONS: readonly Motion[] = ['none', 'zoomIn', 'zoomOut', 'panLeft', 'panRight', 'panUp', 'panDown']
export const FILTERS: readonly Look['filter'][] = ['none', 'bw', 'warm', 'cool', 'vivid', 'vintage', 'cinema']
export const GRADES: readonly string[] = RECIPES.map((recipe) => recipe.id)
export const VOICE_EFFECTS: readonly VoiceEffect[] = ['deep', 'high', 'monster', 'chipmunk', 'elf', 'trickster', 'robot', 'electronic', 'synth', 'tremble', 'echo', 'hall', 'phone', 'megaphone', 'radio', 'lofi', 'underwater']
export const ANIMS: readonly Anim[] = ['none', 'fade', 'pop', 'slideUp', 'slideDown', 'slideLeft', 'slideRight', 'typewriter', 'bounce',
  'flyUp', 'flyDown', 'flyLeft', 'flyRight', 'zoomIn', 'zoomOut', 'spin', 'spring', 'blur', 'wipe', 'glitch']
export const EASES: readonly Ease[] = ['linear', 'in', 'out', 'inOut', 'hold']
export const CAPTION_PRESETS: readonly Captions['preset'][] = ['karaoke', 'box', 'pop', 'clean', 'bold', ...SUPER_STYLES, 'plain', ...WORD_FX]

const ZERO_UP: readonly string[] = ['hdr', 'sharpen', 'denoise', 'grain', 'fade']

export const DOC_LIMITS = { clips: 160, overlays: 60, texts: 80, audio: 160, words: 1200, keyframes: 40, text: 500, markers: 240 } as const
/** The same with what lies in components, wherever it is, so a small document can't hide an endless one. */
const IN_ALL = { components: 60, clips: 320, overlays: 320, texts: 320, audio: 320 } as const
/** What there is too much of, counted with everything in components. */
export function overAll(doc: Tracks): keyof typeof IN_ALL | null {
  const levels = everyTracks(doc)
  if (levels.length - 1 > IN_ALL.components) return 'components'
  return (['clips', 'overlays', 'texts', 'audio'] as const).find((track) => levels.reduce((sum, level) => sum + level[track].length, 0) > IN_ALL[track]) ?? null
}
/** Far past what a video may last, so a document that runs over is seen (`docEndMs`) and refused, not cut to fit in silence. */
const LENGTH_MAX_MS = 10 * VIDEO_MAX_MS
/** Three frames: anything shorter can't be seen or grabbed. */
export const MIN_ITEM_MS = 100
export const SPEED = { min: 0.25, max: 4 } as const

/** `path` names the field for the log, never its contents. */
export class InvalidVideoDoc extends Error {
  override name = 'InvalidVideoDoc'
  constructor(readonly path: string) { super(`Dokumen video tidak valid: ${path}`) }
}

type Fields = Record<string, unknown>
const HEX = /^#[0-9a-f]{6}$/i

function fields(value: unknown, path: string): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InvalidVideoDoc(path)
  return value as Fields
}
function number(value: unknown, min: number, max: number, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new InvalidVideoDoc(path)
  return Math.min(max, Math.max(min, value))
}
const ms = (value: unknown, min: number, max: number, path: string) => Math.round(number(value, min, max, path))
function oneOf<T extends string>(value: unknown, known: readonly T[], path: string): T {
  const found = known.find((item) => item === value)
  if (found === undefined) throw new InvalidVideoDoc(path)
  return found
}
function text(value: unknown, max: number, path: string): string {
  if (typeof value !== 'string') throw new InvalidVideoDoc(path)
  return value.slice(0, max)
}
function color(value: unknown, path: string): string {
  if (typeof value !== 'string' || !HEX.test(value)) throw new InvalidVideoDoc(path)
  return value.toLowerCase()
}
function uuid(value: unknown, path: string): string {
  if (!isUuid(value)) throw new InvalidVideoDoc(path)
  return value
}
/** An item's id: made by the editor, only has to be short and unlike the others. */
function itemId(value: unknown, path: string): string {
  if (typeof value !== 'string' || !/^[\w-]{1,64}$/.test(value)) throw new InvalidVideoDoc(path)
  return value
}
function list<T>(value: unknown, max: number, path: string, read: (item: unknown, path: string) => T): T[] {
  if (!Array.isArray(value) || value.length > max) throw new InvalidVideoDoc(path)
  return value.map((item, index) => read(item, `${path}[${index}]`))
}
function webAddress(value: unknown, path: string): string {
  const address = text(value, 2000, path)
  return /^https?:\/\//i.test(address) ? address : ''
}

function media(value: unknown, path: string, depth: number): Media {
  const row = fields(value, path)
  if (row.kind === 'image') return { kind: 'image', assetId: uuid(row.assetId, `${path}.assetId`) }
  if (row.kind === 'color') return { kind: 'color', color: color(row.color, `${path}.color`), ...(row.to == null ? {} : { to: color(row.to, `${path}.to`) }) }
  if (row.kind === 'adjust') return { kind: 'adjust' }
  if (row.kind === 'group' ? depth >= MAX_DEPTH : row.kind !== 'video') throw new InvalidVideoDoc(`${path}.kind`)
  const played = {
    trimStartMs: ms(row.trimStartMs, 0, 24 * 3600_000, `${path}.trimStartMs`),
    speed: number(row.speed, SPEED.min, SPEED.max, `${path}.speed`),
    volume: number(row.volume, 0, 2, `${path}.volume`),
  }
  if (row.kind === 'video') return { kind: 'video', assetId: uuid(row.assetId, `${path}.assetId`), ...played }
  return { kind: 'group', name: text(row.name, 60, `${path}.name`), ...played, ...tracks(row, `${path}.`, depth + 1) }
}

/** What lies on the tracks of the project or of a component, `depth` components deep. Ids are told apart on one level only. */
function tracks(row: Fields, path: string, depth: number): Tracks {
  const found: Tracks = {
    clips: list(row.clips, DOC_LIMITS.clips, `${path}clips`, (item, at) => clip(item, at, depth)),
    overlays: list(row.overlays, DOC_LIMITS.overlays, `${path}overlays`, (item, at) => overlay(item, at, depth)),
    texts: list(row.texts, DOC_LIMITS.texts, `${path}texts`, textItem),
    audio: list(row.audio, DOC_LIMITS.audio, `${path}audio`, audio),
  }
  const ids = [...found.clips, ...found.overlays, ...found.texts, ...found.audio].map((item) => item.id)
  if (new Set(ids).size !== ids.length) throw new InvalidVideoDoc(`${path}id`)
  return found
}

function look(value: unknown, path: string): Look {
  const row = fields(value, path)
  const grade = row.grade == null ? null : fields(row.grade, `${path}.grade`)
  return {
    filter: oneOf(row.filter, FILTERS, `${path}.filter`),
    brightness: number(row.brightness, -100, 100, `${path}.brightness`),
    contrast: number(row.contrast, -100, 100, `${path}.contrast`),
    saturation: number(row.saturation, -100, 100, `${path}.saturation`),
    ...(row.blur ? { blur: number(row.blur, 0, 100, `${path}.blur`) } : {}),
    ...(grade ? { grade: { id: oneOf(grade.id, GRADES, `${path}.grade.id`), amount: Math.round(number(grade.amount, 0, 100, `${path}.grade.amount`)) } } : {}),
  }
}

function effects(value: unknown, path: string): Effects {
  const row = fields(value, path)
  const part = (key: 'adjust' | 'mask' | 'key' | 'lamp') => row[key] == null ? null : fields(row[key], `${path}.${key}`)
  const share = (from: Fields, key: string, at: string, min = 0, max = 1) => number(from[key], min, max, `${path}.${at}.${key}`)
  const adjust = part('adjust')
  const mask = part('mask')
  const key = part('key')
  const lamp = part('lamp')
  const adjusted = ADJUSTS.flatMap((name) => adjust?.[name] ? [[name, share(adjust, name, 'adjust', ZERO_UP.includes(name) ? 0 : -1)] as const] : []).filter(([, much]) => much)
  return {
    ...(row.fx == null ? {} : {
      fx: list(row.fx, MAX_FX, `${path}.fx`, (item, at) => {
        const one = fields(item, at)
        return { kind: oneOf(one.kind, FX_KINDS, `${at}.kind`), amount: number(one.amount, 0, 1, `${at}.amount`), speed: number(one.speed, 0, 3, `${at}.speed`) }
      }),
    }),
    ...(adjusted.length ? { adjust: Object.fromEntries(adjusted) } : {}),
    ...(mask ? {
      mask: {
        shape: oneOf(mask.shape, MASK_SHAPES, `${path}.mask.shape`),
        x: share(mask, 'x', 'mask', -1), y: share(mask, 'y', 'mask', -1),
        width: share(mask, 'width', 'mask', 0.01, 2), height: share(mask, 'height', 'mask', 0.01, 2),
        rotation: share(mask, 'rotation', 'mask', -360, 360), feather: share(mask, 'feather', 'mask'),
        ...(mask.invert === true && { invert: true as const }),
      },
    } : {}),
    ...(key ? {
      key: {
        color: color(key.color, `${path}.key.color`), similarity: share(key, 'similarity', 'key'), smooth: share(key, 'smooth', 'key'),
        spill: share(key, 'spill', 'key'), shadow: share(key, 'shadow', 'key'),
      },
    } : {}),
    ...(lamp ? {
      lamp: {
        x: share(lamp, 'x', 'lamp'), y: share(lamp, 'y', 'lamp'), strength: share(lamp, 'strength', 'lamp'), width: share(lamp, 'width', 'lamp'),
        color: color(lamp.color, `${path}.lamp.color`), dim: share(lamp, 'dim', 'lamp'),
      },
    } : {}),
  }
}
/** Nothing at all in it is the same as no effects. */
function withEffects(row: Fields, path: string): { effects?: Effects } {
  const read = row.effects == null ? {} : effects(row.effects, `${path}.effects`)
  return Object.keys(read).length ? { effects: read } : {}
}

const TRANSFORM_RANGE: Record<keyof Transform, readonly [number, number]> = {
  x: [-2, 3], y: [-2, 3], scale: [0.01, 20], rotation: [-3600, 3600], opacity: [0, 1],
}
const TRANSFORM_KEYS = Object.keys(TRANSFORM_RANGE) as (keyof Transform)[]

function transform(value: unknown, path: string): Transform {
  const row = fields(value, path)
  const read = (key: keyof Transform) => number(row[key], ...TRANSFORM_RANGE[key], `${path}.${key}`)
  return { x: read('x'), y: read('y'), scale: read('scale'), rotation: read('rotation'), opacity: read('opacity') }
}

function keyframe(value: unknown, path: string): Keyframe {
  const row = fields(value, path)
  const frame: Keyframe = { atMs: ms(row.atMs, 0, VIDEO_MAX_MS, `${path}.atMs`), ease: oneOf(row.ease, EASES, `${path}.ease`) }
  for (const key of TRANSFORM_KEYS) if (row[key] !== undefined) frame[key] = number(row[key], ...TRANSFORM_RANGE[key], `${path}.${key}`)
  return frame
}

const withLayer = (row: Fields, path: string) => (row.layer == null ? {} : { layer: Math.round(number(row.layer, 1, 999, `${path}.layer`)) })

function timed(row: Fields, path: string) {
  const startMs = ms(row.startMs, 0, LENGTH_MAX_MS, `${path}.startMs`)
  return {
    id: itemId(row.id, `${path}.id`),
    startMs,
    durationMs: ms(row.durationMs, MIN_ITEM_MS, LENGTH_MAX_MS, `${path}.durationMs`),
    transform: transform(row.transform, `${path}.transform`),
    keyframes: list(row.keyframes, DOC_LIMITS.keyframes, `${path}.keyframes`, keyframe).toSorted((a, b) => a.atMs - b.atMs),
    enter: oneOf(row.enter, ANIMS, `${path}.enter`),
    exit: oneOf(row.exit, ANIMS, `${path}.exit`),
    ...(row.card === true ? { card: true as const } : {}),
    ...withGroup(row, path),
    ...(row.enterMs != null && { enterMs: ms(row.enterMs, 50, 5000, `${path}.enterMs`) }),
    ...(row.exitMs != null && { exitMs: ms(row.exitMs, 50, 5000, `${path}.exitMs`) }),
    ...(row.loop != null && { loop: oneOf(row.loop, LOOPS, `${path}.loop`) }),
    ...withLayer(row, path),
  }
}

function frame(value: unknown, path: string): NonNullable<Clip['frame']> {
  const row = fields(value, path)
  const film = row.film == null ? null : media(row.film, `${path}.film`, MAX_DEPTH)
  if (film && film.kind !== 'video') throw new InvalidVideoDoc(`${path}.film.kind`)
  return {
    color: color(row.color, `${path}.color`), to: color(row.to, `${path}.to`), accent: color(row.accent, `${path}.accent`),
    aspect: number(row.aspect, 0.4, 2.5, `${path}.aspect`), top: number(row.top, 0, 0.6, `${path}.top`),
    ...(row.plain === true && { plain: true as const }),
    ...(film && { film }),
  }
}

const withGroup = (row: Fields, path: string): { group?: string } => (row.group == null ? {} : { group: itemId(row.group, `${path}.group`) })

/** At least a tenth of the picture stays on either axis. */
function withCrop(row: Fields, path: string): { crop?: Crop } {
  if (row.crop == null) return {}
  const crop = fields(row.crop, `${path}.crop`)
  const side = (name: keyof Crop, most: number) => number(crop[name], 0, most, `${path}.crop.${name}`)
  const left = side('left', 0.9)
  const top = side('top', 0.9)
  const right = side('right', 0.9 - left)
  const bottom = side('bottom', 0.9 - top)
  return left || top || right || bottom ? { crop: { left, top, right, bottom } } : {}
}

function clip(value: unknown, path: string, depth: number): Clip {
  const row = fields(value, path)
  const shown = media(row.media, `${path}.media`, depth)
  if (shown.kind === 'adjust') throw new InvalidVideoDoc(`${path}.media.kind`)
  const focus = fields(row.focus, `${path}.focus`)
  const transition = fields(row.transition, `${path}.transition`)
  const span = row.motionSpan == null ? null : fields(row.motionSpan, `${path}.motionSpan`)
  const from = span && number(span.from, 0, 1, `${path}.motionSpan.from`)
  return {
    id: itemId(row.id, `${path}.id`),
    media: shown,
    durationMs: ms(row.durationMs, MIN_ITEM_MS, LENGTH_MAX_MS, `${path}.durationMs`),
    fit: oneOf(row.fit, ['cover', 'contain', 'blur'], `${path}.fit`),
    focus: { x: number(focus.x, 0, 1, `${path}.focus.x`), y: number(focus.y, 0, 1, `${path}.focus.y`) },
    zoom: number(row.zoom, 0.1, 10, `${path}.zoom`),
    flipX: row.flipX === true,
    ...(row.flipY === true && { flipY: true as const }),
    motion: oneOf(row.motion, MOTIONS, `${path}.motion`),
    ...(span && from !== null ? { motionSpan: { from, to: number(span.to, from, 1, `${path}.motionSpan.to`) } } : {}),
    ...(row.travel != null ? { travel: number(row.travel, 0, 1, `${path}.travel`) } : {}),
    ...(row.frame != null ? { frame: frame(row.frame, `${path}.frame`) } : {}),
    look: look(row.look, `${path}.look`),
    transition: {
      kind: oneOf(transition.kind, TRANSITIONS, `${path}.transition.kind`),
      durationMs: ms(transition.durationMs, 0, 3000, `${path}.transition.durationMs`),
      ...(transition.noSliver === true && { noSliver: true as const }),
    },
    ...withEffects(row, path),
    ...withCrop(row, path),
    ...withGroup(row, path),
    // Two makers, a line each, on a frame with film behind it.
    credit: text(row.credit, 601, `${path}.credit`),
    sourceUrl: webAddress(row.sourceUrl, `${path}.sourceUrl`),
    ...(row.line ? { line: text(row.line, 400, `${path}.line`) } : {}),
  }
}

/** Only a colour is drawn as a shape. What has no fill has a line, or there would be nothing to see. */
function withShape(row: Fields, path: string, { kind }: Media): { shape?: Shape } {
  if (row.shape == null || kind !== 'color') return {}
  const shape = fields(row.shape, `${path}.shape`)
  const line = shape.line == null ? null : fields(shape.line, `${path}.shape.line`)
  const form = oneOf(shape.kind, SHAPE_KINDS, `${path}.shape.kind`)
  const hollow = shape.hollow === true && !isLineKind(form)
  return {
    shape: {
      kind: form,
      ...(hollow && { hollow }),
      ...(!line && (hollow || isLineKind(form)) && { line: { width: LINE_WIDTH } }),
      ...(line && {
        line: {
          width: number(line.width, 0.001, 0.1, `${path}.shape.line.width`),
          ...(line.color != null && { color: color(line.color, `${path}.shape.line.color`) }),
          ...(line.dash != null && { dash: oneOf(line.dash, STROKE_DASHES, `${path}.shape.line.dash`) }),
        },
      }),
    },
  }
}

function overlay(value: unknown, path: string, depth: number): Overlay {
  const row = fields(value, path)
  const shown = media(row.media, `${path}.media`, depth)
  return {
    ...timed(row, path),
    media: shown,
    width: number(row.width, 0.01, 4, `${path}.width`),
    height: number(row.height, 0.01, 4, `${path}.height`),
    radius: number(row.radius, 0, 0.5, `${path}.radius`),
    look: look(row.look, `${path}.look`),
    ...withEffects(row, path),
    ...withCrop(row, path),
    ...(row.blend == null ? {} : { blend: oneOf(row.blend, BLENDS, `${path}.blend`) }),
    ...withShape(row, path, shown),
  }
}

function textStyle(value: unknown, path: string): TextStyle {
  const row = fields(value, path)
  if (!isGoogleFont(row.font)) throw new InvalidVideoDoc(`${path}.font`)
  const stroke = row.stroke == null ? null : fields(row.stroke, `${path}.stroke`)
  const box = row.box == null ? null : fields(row.box, `${path}.box`)
  const word = row.word == null ? null : fields(row.word, `${path}.word`)
  return {
    font: row.font,
    size: number(row.size, 0.005, 0.6, `${path}.size`),
    weight: Math.round(number(row.weight, 100, 900, `${path}.weight`) / 100) * 100,
    italic: row.italic === true,
    uppercase: row.uppercase === true,
    align: oneOf(row.align, ['left', 'center', 'right'], `${path}.align`),
    color: color(row.color, `${path}.color`),
    stroke: stroke && { color: color(stroke.color, `${path}.stroke.color`), width: number(stroke.width, 0, 0.05, `${path}.stroke.width`) },
    shadow: row.shadow === true,
    box: box && {
      color: color(box.color, `${path}.box.color`),
      opacity: number(box.opacity, 0, 1, `${path}.box.opacity`),
      radius: number(box.radius, 0, 0.5, `${path}.box.radius`),
      ...(typeof box.auto === 'boolean' && { auto: box.auto }),
      ...(box.shape != null && { shape: oneOf(box.shape, BUBBLES, `${path}.box.shape`) }),
    },
    lineHeight: number(row.lineHeight, 0.7, 3, `${path}.lineHeight`),
    letterSpacing: number(row.letterSpacing, -0.1, 0.5, `${path}.letterSpacing`),
    ...(row.gradient != null && { gradient: color(row.gradient, `${path}.gradient`) }),
    ...(row.glow != null && { glow: color(row.glow, `${path}.glow`) }),
    ...(word && { word: { fx: oneOf(word.fx, WORD_FX, `${path}.word.fx`), color: color(word.color, `${path}.word.color`) } }),
  }
}

function textItem(value: unknown, path: string): TextItem {
  const row = fields(value, path)
  return {
    ...timed(row, path),
    text: text(row.text, DOC_LIMITS.text, `${path}.text`),
    width: number(row.width, 0.05, 2, `${path}.width`),
    style: textStyle(row.style, `${path}.style`),
    ...(row.pinned === true ? { pinned: true as const } : {}),
    ...(row.title === true ? { title: true as const } : {}),
    ...(row.icon != null && { icon: oneOf(row.icon, ICON_IDS, `${path}.icon`) }),
  }
}

function captions(value: unknown): Captions {
  const row = fields(value, 'captions')
  return {
    on: row.on === true,
    words: list(row.words, DOC_LIMITS.words, 'captions.words', (item, path) => {
      const word = fields(item, path)
      const startMs = ms(word.startMs, 0, VIDEO_MAX_MS, `${path}.startMs`)
      return { text: text(word.text, 60, `${path}.text`), startMs, endMs: ms(word.endMs, startMs, VIDEO_MAX_MS, `${path}.endMs`), ...(word.glue === true && { glue: true as const }), ...(word.end === true && { end: true as const }),
        ...(word.key === true && { key: true as const }), ...(word.card === true && { card: true as const }) }
    }).toSorted((a, b) => a.startMs - b.startMs),
    preset: oneOf(row.preset, CAPTION_PRESETS, 'captions.preset'),
    style: textStyle(row.style, 'captions.style'),
    highlight: color(row.highlight, 'captions.highlight'),
    y: number(row.y, 0, 1, 'captions.y'),
    wordsPerView: Math.round(number(row.wordsPerView, 1, 12, 'captions.wordsPerView')),
    ...(row.tidy === true && { tidy: true as const }),
    ...(row.enter != null && { enter: oneOf(row.enter, ANIMS, 'captions.enter') }),
    ...(row.enterMs != null && { enterMs: ms(row.enterMs, 50, 5000, 'captions.enterMs') }),
    ...withLayer(row, 'captions'),
  }
}

function audio(value: unknown, path: string): AudioItem {
  const row = fields(value, path)
  const voice = row.voice == null ? null : fields(row.voice, `${path}.voice`)
  const startMs = ms(row.startMs, 0, LENGTH_MAX_MS, `${path}.startMs`)
  const durationMs = ms(row.durationMs, MIN_ITEM_MS, LENGTH_MAX_MS, `${path}.durationMs`)
  return {
    id: itemId(row.id, `${path}.id`),
    ...withGroup(row, path),
    role: oneOf(row.role, ['voice', 'music', 'sfx'], `${path}.role`),
    assetId: uuid(row.assetId, `${path}.assetId`),
    startMs, durationMs,
    trimStartMs: ms(row.trimStartMs, 0, 24 * 3600_000, `${path}.trimStartMs`),
    volume: number(row.volume, 0, 2, `${path}.volume`),
    fadeInMs: ms(row.fadeInMs, 0, durationMs, `${path}.fadeInMs`),
    fadeOutMs: ms(row.fadeOutMs, 0, durationMs, `${path}.fadeOutMs`),
    duck: row.duck === true,
    ...(row.effect == null ? {} : { effect: oneOf(row.effect, VOICE_EFFECTS, `${path}.effect`) }),
    voice: voice && {
      name: text(voice.name, 60, `${path}.voice.name`),
      text: text(voice.text, 1000, `${path}.voice.text`),
      ...(voice.say == null ? {} : { say: text(voice.say, 2000, `${path}.voice.say`) }),
      ratePct: Math.round(number(voice.ratePct, -50, 100, `${path}.voice.ratePct`)),
      clipId: voice.clipId == null ? null : itemId(voice.clipId, `${path}.voice.clipId`),
    },
  }
}

/** Throws InvalidVideoDoc. Out-of-range numbers are pulled in; a wrong type, word or id is refused. */
export function parseVideoDoc(value: unknown): VideoDoc {
  const row = fields(value, 'doc')
  if (row.version !== VIDEO_DOC_VERSION) throw new InvalidVideoDoc('version')
  const doc: VideoDoc = {
    version: VIDEO_DOC_VERSION,
    ratio: oneOf(row.ratio, Object.keys(VIDEO_SIZES) as VideoRatio[], 'ratio'),
    background: color(row.background, 'background'),
    ...tracks(row, '', 0),
    captions: captions(row.captions),
    ...(row.markers == null ? {} : { markers: [...new Set(list(row.markers, DOC_LIMITS.markers, 'markers', (at, path) => ms(at, 0, VIDEO_MAX_MS, path)))].toSorted((a, b) => a - b) }),
  }
  const over = overAll(doc)
  if (over) throw new InvalidVideoDoc(over)
  return doc
}

/** One component by itself, by the rules a project has for one on its tracks. */
export function parseComponent(value: unknown): Component {
  const doc = parseVideoDoc({ ...emptyDoc(), overlays: [{ ...newOverlay({ kind: 'color', color: '#000000' }, 0), media: value }] })
  const [{ media }] = doc.overlays
  if (media.kind !== 'group') throw new InvalidVideoDoc('kind')
  return media
}
