import {
  textUnit, VIDEO_DOC_VERSION, VIDEO_SIZES,
  type AudioItem, type Captions, type Clip, type Look, type Media, type Overlay, type TextItem, type TextStyle, type VideoDoc, type VideoRatio,
} from './doc'

/** What a new item starts as, for the editor and for a reel made by AI. */

export const PLAIN_LOOK: Look = { filter: 'none', brightness: 0, contrast: 0, saturation: 0 }
/** A clip without a chosen length: long enough to see, short enough for a reel. */
export const PHOTO_MS = 3000
export const TRANSITION_MS = 400

/**
 * Bold white letters with a firm black outline and a soft shadow that follows them: they read on any picture, so the
 * picture keeps its full light. A shade or a box behind words is the owner's choice in the editor.
 */
export const TEXT_STYLE: TextStyle = {
  font: 'Inter', size: 0.075, weight: 800, italic: false, uppercase: false, align: 'center', color: '#ffffff',
  stroke: { color: '#000000', width: 0.007 }, shadow: true, box: null, lineHeight: 1.15, letterSpacing: 0,
}

/** For a credit or a source line: a thinner outline, so small letters stay open. */
export const SMALL_STYLE: TextStyle = { ...TEXT_STYLE, weight: 600, stroke: { color: '#000000', width: 0.003 } }

/** Above the band Instagram covers with its caption and buttons (the lowest 35%). */
export const CAPTIONS: Captions = {
  on: true, words: [], preset: 'karaoke', highlight: '#ffd43b', y: 0.6, wordsPerView: 4, tidy: true,
  style: { ...TEXT_STYLE, size: 0.07 },
}

export const newId = () => crypto.randomUUID()

export const emptyDoc = (ratio: VideoRatio = '9:16'): VideoDoc => ({
  version: VIDEO_DOC_VERSION, ratio, background: '#101014', clips: [], overlays: [], texts: [], captions: { ...CAPTIONS, words: [] }, audio: [],
})

export const newClip = (media: Media, durationMs = PHOTO_MS, extra: Partial<Clip> = {}): Clip => ({
  id: newId(), media, durationMs, fit: 'cover', focus: { x: 0.5, y: 0.5 }, zoom: 1, flipX: false, motion: 'none', look: { ...PLAIN_LOOK },
  transition: { kind: 'none', durationMs: TRANSITION_MS }, credit: '', sourceUrl: '', ...extra,
})

export const newText = (text: string, startMs: number, durationMs = PHOTO_MS, extra: Partial<TextItem> = {}): TextItem => ({
  id: newId(), startMs, durationMs, transform: { x: 0.5, y: 0.3, scale: 1, rotation: 0, opacity: 1 }, keyframes: [], enter: 'fade', exit: 'none',
  text, width: 0.84, style: { ...TEXT_STYLE }, ...extra,
})

/** About how tall a text stands, as a share of the picture's height: enough to keep two texts apart without a canvas. */
export function textHeight({ text, width, style }: Pick<TextItem, 'text' | 'width' | 'style'>, ratio: VideoRatio): number {
  const frame = VIDEO_SIZES[ratio]
  const size = style.size * textUnit(frame.width, frame.height)
  const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil((line.length * size * 0.58) / (width * frame.width))), 0)
  return (lines * size * style.lineHeight) / frame.height
}

const cut = (text: string, max: number) => text.length > max ? `${text.slice(0, max).replace(/(\S)\s+\S*$/, '$1').slice(0, max - 1)}…` : text
/** "Foto: name / licence" as it stands on the picture: a long name in short. The clip and its file keep the whole one. */
export const shortCredit = (credit: string): string => credit.split('\n').map(shortLine).join('\n')
function shortLine(credit: string): string {
  const [, kind, maker, license] = /^(.*?:\s)(.+)\s\/\s(.+)$/.exec(credit) ?? []
  return kind ? `${kind}${cut(maker.split(/\s[-–|]\s|\s?\(|,\s/)[0] || maker, 22)} / ${cut(license, 24)}` : credit
}
export const isCreditOf = (text: string, credit: string) => credit !== '' && (text === credit || text === shortCredit(credit))

export const CREDIT_Y = 0.15
/** Nearly the whole width, to stay on one line. */
const CREDIT_WIDTH = 0.9
/** Who made a photo or film, small in the corner Instagram leaves free. The licence asks for it, so it must stay readable. */
export const newCredit = (credit: string, startMs: number, durationMs: number): TextItem => newText(shortCredit(credit), startMs, durationMs, {
  transform: { x: 0.5, y: CREDIT_Y, scale: 1, rotation: 0, opacity: 1 }, enter: 'none', width: CREDIT_WIDTH,
  style: { ...SMALL_STYLE, size: 0.032, lineHeight: 1.35 },
})

/** The same credit where the words of a text style (`engine/supers.ts`) keep the middle: small and faint in the lowest left corner, `y` its lower edge. */
const FAINT_STYLE: TextStyle = { ...TEXT_STYLE, size: 0.026, weight: 500, italic: true, align: 'left', stroke: null, shadow: false, lineHeight: 1.3 }
export function newFaint(text: string, startMs: number, durationMs: number, bottom = 0.975): TextItem {
  const item = newText(shortCredit(text), startMs, durationMs, { enter: 'none', width: CREDIT_WIDTH, style: FAINT_STYLE })
  return { ...item, transform: { x: 0.5, y: bottom - textHeight(item, '9:16') / 2, scale: 1, rotation: 0, opacity: 0.55 } }
}

export const newOverlay = (media: Media, startMs: number, durationMs = PHOTO_MS, extra: Partial<Overlay> = {}): Overlay => ({
  id: newId(), startMs, durationMs, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }, keyframes: [], enter: 'fade', exit: 'none',
  media, width: 0.5, height: 0.28, radius: 0.02, look: { ...PLAIN_LOOK }, ...extra,
})

export const newAudio = (role: AudioItem['role'], assetId: string, startMs: number, durationMs: number, extra: Partial<AudioItem> = {}): AudioItem => ({
  id: newId(), role, assetId, startMs, durationMs, trimStartMs: 0, volume: role === 'music' ? 0.35 : 1,
  fadeInMs: 0, fadeOutMs: role === 'music' ? Math.min(800, durationMs) : 0, duck: role === 'music', voice: null, ...extra,
})

/** Where a song starts again: too short to hear as a pause, long enough that a hard cut doesn't click. */
export const SONG_JOIN_MS = 150
/** Below this a sound is no song: over and over it would only be noise. */
const SONG_MIN_MS = 2000

/** `first` played to `endMs`: it runs on in its file of `wholeMs`, starts again as often as it takes, and fades out at the end. */
export function playToEnd(first: AudioItem, wholeMs: number, endMs: number, fadeOutMs: number): AudioItem[] {
  const items = [{ ...first, durationMs: Math.min(endMs - first.startMs, Math.max(first.durationMs, wholeMs - first.trimStartMs)) }]
  for (let at = first.startMs + items[0].durationMs; wholeMs >= SONG_MIN_MS && at <= endMs - 200; at += wholeMs) {
    items.push({ ...first, id: newId(), startMs: at, trimStartMs: 0, durationMs: Math.min(wholeMs, endMs - at), fadeInMs: SONG_JOIN_MS })
  }
  return items.map((item, index) => ({ ...item, fadeOutMs: index < items.length - 1 ? SONG_JOIN_MS : Math.min(fadeOutMs, item.durationMs) }))
}
