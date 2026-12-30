import type { AudioItem, CaptionWord, Clip, Media, Motion, TextItem, VideoDoc } from './doc'
import { BACKDROP_BRIGHTNESS, frameLook, reelCard, type CardLook, type ReelCard } from './reel-cards'
import { CAPTIONS, emptyDoc, newAudio, newClip, CREDIT_Y, newCredit, newFaint, newText, playToEnd, SMALL_STYLE, TEXT_STYLE, textHeight, TRANSITION_MS } from './defaults'
import { captionPages, contentWords, glueWords, lineWords, saidByTitle, sharedWords, type CaptionPage } from './engine/captions'
import type { WideFit } from './engine/node/wide'
import type { ReelScene } from './options'
import type { CaptionLook } from './presets'
import { clipSpans, pictureSpan } from './timeline'

/** A reel put together from its parts. Pure: the times come from the voice, everything else hangs on them. */

export interface ReelVisual {
  assetId: string
  kind: 'image' | 'video'
  /** 0 for a picture. */
  durationMs: number
  /** A wide news photo, which may not fill the screen as other pictures do. */
  whole: boolean
  /** What becomes of such a photo; without it, the whole picture over a blurred copy. */
  wide?: WideFit
  focus: { x: number; y: number }
  /** What a closer shot aims at: a head, a working hand, the part that tells what the thing is. */
  close?: { x: number; y: number }
  credit: string
  sourceUrl: string
  /** Taken somewhere else than the place the scene's title names: the title stays off, or it would name this place. */
  untitled?: boolean
}
/** What one scene shows: pictures, or a designed card when none fits. */
export interface SceneVisuals { card: ReelCard | null; shots: ReelVisual[] }
export interface ReelPart {
  scene: Pick<ReelScene, 'voice' | 'say' | 'onScreen' | 'motion' | 'transition'>
  voice: { assetId: string; durationMs: number; words: CaptionWord[] }
  visuals: SceneVisuals
}

/** A breath between two scenes, and a moment to look at the last one. */
export const SCENE_GAP_MS = 250
const TAIL_MS = 900
/** No still picture stands longer than this: a longer one is cut to a closer shot of itself (owner's rule, 28 Dec 2026). */
export const STILL_MS = 4000
/** Under big words the pictures change faster, always with a plain cut (after the owner's references, 30 Dec 2026). */
const SUPER_STILL_MS = 2600
/** Behind them where a scene has no picture. */
const SUPER_GROUND = '#0e0e11'
/** This many pages of a reel at most stand on a white card. */
const CARD_PAGES_MAX = 4
const SLOWEST = 0.5
const MOTIONS: Motion[] = ['zoomIn', 'panRight', 'zoomOut', 'panLeft']
/** How close the shots of one picture are. */
export const CLOSER_ZOOM = 1.35
const SHOT_ZOOMS = [1, CLOSER_ZOOM, 1.15]
/** The story's own photo moves gently: close in, a watermark would go or a phone number stand out. */
const WHOLE_ZOOMS = [1, 1.18, 1.08]
/** A photo in a frame is cropped to it already, so it comes closer by less. */
const FRAMED_ZOOMS = [1, 1.08, 1.04]
/** A sharp wide photo that fills the screen pans this far, in frame widths, without growing. */
const WIDE_TRAVEL = 0.35
/** Room under a title, and the lowest and highest a frame for a wide photo starts, as shares of the height. */
const FRAME_GAP = 0.03
const FRAME_TOP = { untitled: 0.24, least: 0.29, most: 0.44 }
/** A title shorter on screen than this is not worth showing. */
const TITLE_LEAST_MS = 1200
const MUSIC_FADE_IN_MS = 800
const MUSIC_FADE_OUT_MS = 1500
/**
 * Music 18 to 22 dB under the voice while someone speaks. Measured in loudness (LUFS): the library's tracks are -16 to -17,
 * Ardi speaks at -17 and the other voices at -20 to -21; ducking takes 13 dB more off. A song's quiet parts fall 2 to 4 dB lower
 * in a finished reel, so this aims at the loud end.
 */
const musicVolume = (voice: string) => voice === 'id-ID-ArdiNeural' ? 0.52 : 0.37

/** Titles hang from this height, clear of the credit above them however many lines they take. */
const TITLE_TOP = 0.2
const LABEL_GAP = 0.035
/** The source line above two faint credits. */
const SOURCE_BOTTOM = 0.935

/** How long each scene is on screen. */
export const sceneSpans = (parts: readonly { voice: { durationMs: number } }[]) =>
  parts.map((part, index) => part.voice.durationMs + (index === parts.length - 1 ? TAIL_MS : SCENE_GAP_MS))

/** How much of the video is film, 0..1; the rest is stills and cards, a film darkened behind one not counted. */
export function filmShare(doc: VideoDoc): number {
  const spans = clipSpans(doc)
  const ms = (of: (clip: Clip) => boolean) => doc.clips.reduce((sum, clip, index) => sum + (of(clip) ? spans[index].endMs - spans[index].startMs : 0), 0)
  return ms(({ media, look }) => media.kind === 'video' && look.brightness > BACKDROP_BRIGHTNESS) / Math.max(1, ms(() => true))
}

/** The speed a video plays at to fill `ms`, or null when even slowed down it is too short. */
export function fillSpeed(durationMs: number, ms: number): number | null {
  if (durationMs >= ms) return 1
  const speed = durationMs / ms
  return speed >= SLOWEST ? Math.floor(speed * 100) / 100 : null
}

/** A film behind a card or a framed photo. */
interface Film { media: Extract<Media, { kind: 'video' }>; focus: { x: number; y: number }; credit: string; sourceUrl: string }

/**
 * A film of the reel to play, darkened and silent, behind scene `scene` for `ms`: one the scenes beside it don't show,
 * then the one used least behind others, from later in it than where it plays in front. Null when none is long enough.
 */
function backdrops(parts: readonly ReelPart[]): (scene: number, ms: number) => Film | null {
  const shown = (part: ReelPart) => (part.visuals.card ? [] : part.visuals.shots)
  const films = [...new Map(parts.flatMap(shown).filter((visual) => visual.kind === 'video').map((visual) => [visual.assetId, visual])).values()]
  const used = new Map<string, number>()
  return (scene, ms) => {
    const beside = new Set(parts.slice(Math.max(0, scene - 1), scene + 2).flatMap(shown).map((visual) => visual.assetId))
    const cost = ({ assetId }: ReelVisual) => (beside.has(assetId) ? 100 : 0) + (used.get(assetId) ?? 0)
    const [best] = films.flatMap((visual) => {
      const speed = fillSpeed(visual.durationMs, ms)
      return speed === null ? [] : [{ visual, speed }]
    }).sort((a, b) => cost(a.visual) - cost(b.visual))
    if (!best) return null
    const { visual: { assetId, durationMs, focus, credit, sourceUrl }, speed } = best
    used.set(assetId, (used.get(assetId) ?? 0) + 1)
    const trimStartMs = Math.floor(Math.max(0, durationMs - ms * speed) * 0.7)
    return { media: { kind: 'video', assetId, trimStartMs, speed, volume: 0 }, focus, credit, sourceUrl }
  }
}

type Drawn = Pick<Clip, 'media' | 'motion' | 'fit' | 'focus' | 'zoom' | 'credit' | 'sourceUrl' | 'travel' | 'frame'>

/**
 * When a scene's title shows. Subtitles never give way, so the title does: it stays off while one says the same, on its
 * longest free stretch or not at all.
 */
export function titleWindow(title: string, pages: readonly CaptionPage[], startMs: number, endMs: number, hook: boolean): { startMs: number; endMs: number } | null {
  const few = contentWords(title).length === 1
  const taken = pages.filter((page) => {
    if (page.endMs <= startMs || page.startMs >= endMs) return false
    const { shared } = sharedWords(page, title)
    return saidByTitle(page, title) || shared >= 2 || (few && shared === 1)
  })
  if (!taken.length) return { startMs, endMs }
  if (hook) {
    if (taken[0].startMs - startMs >= TITLE_LEAST_MS) return { startMs, endMs: taken[0].startMs }
    // An opening title that only shares words with the speech stands from the first frame all the same.
    if (!taken.some((page) => saidByTitle(page, title))) return { startMs, endMs }
  }
  let best = { startMs, endMs: startMs }
  let from = startMs
  for (const page of [...taken, { startMs: endMs, endMs }]) {
    const to = Math.min(page.startMs, endMs)
    if (to - from > best.endMs - best.startMs) best = { startMs: from, endMs: to }
    from = Math.max(from, page.endMs)
  }
  return best.endMs - best.startMs >= TITLE_LEAST_MS ? best : null
}

interface Framing { look: Omit<NonNullable<Clip['frame']>, 'aspect' | 'top'>; top: number }

function mediaOf(visual: ReelVisual | undefined, ms: number, order: number, wish: Motion, shot: number, framing: Framing): Drawn {
  if (!visual) return { motion: 'none', fit: 'cover', focus: { x: 0.5, y: 0.5 }, zoom: 1, credit: '', sourceUrl: '', media: { kind: 'color', color: '#1c1f2a', to: '#0b0b12' } }
  const fills = !!visual.wide && 'fill' in visual.wide
  const framed = visual.wide && 'aspect' in visual.wide ? { ...framing.look, aspect: visual.wide.aspect, top: framing.top } : null
  const shared = {
    fit: visual.whole && !visual.wide ? 'blur' as const : 'cover' as const, zoom: (framed ? FRAMED_ZOOMS : visual.whole ? WHOLE_ZOOMS : SHOT_ZOOMS)[shot % SHOT_ZOOMS.length],
    credit: visual.credit, sourceUrl: visual.sourceUrl, focus: (shot && visual.close) || visual.focus,
    ...(framed && { frame: framed }),
  }
  // A still always moves, however quiet the script wants it; a whole one only nearer or farther, so no side of it goes.
  // A wide one that fills the screen goes across, one way and then back.
  const moves: Motion[] = fills ? ['panRight', 'panLeft'] : visual.whole ? MOTIONS.filter((motion) => motion.startsWith('zoom')) : MOTIONS
  if (visual.kind === 'image') return { ...shared, ...(fills && { travel: WIDE_TRAVEL }), motion: shot || wish === 'none' || (visual.whole && !moves.includes(wish)) ? moves[order % moves.length] : wish, media: { kind: 'image', assetId: visual.assetId } }
  const speed = fillSpeed(visual.durationMs, ms) ?? SLOWEST
  // Past the title card many free videos open with, when there is film to spare. Silent: the narrator speaks.
  const trimStartMs = Math.min(2000, Math.max(0, Math.floor(visual.durationMs - ms * speed)))
  return { ...shared, motion: 'none', media: { kind: 'video', assetId: visual.assetId, trimStartMs, speed, volume: 0 } }
}

interface Shot { visual: ReelVisual | undefined; ms: number; shot: number }

/** A scene cut into shots: its pictures share the time, and one that would stand still too long is cut to a closer look. */
export function shotsOf(visuals: readonly ReelVisual[], span: number, over: number, stillMs = STILL_MS): Shot[] {
  const parts = Math.max(1, visuals.length)
  return Array.from({ length: parts }, (_, part) => {
    const visual = visuals[part] as ReelVisual | undefined
    const from = Math.round(span * part / parts)
    const ms = Math.round(span * (part + 1) / parts) - from
    const count = visual?.kind === 'image' ? Math.ceil((ms + (part === parts - 1 ? over : 0)) / stillMs) : 1
    return Array.from({ length: count }, (_, shot) => ({ visual, shot, ms: Math.round(ms * (shot + 1) / count) - Math.round(ms * shot / count) }))
  }).flat()
}

/** The title with no line break inside a name or between an amount and its unit, as long as they fit on a line. */
export function wholeNames(title: string): string {
  const words = glueWords(title.split(' ').map((text) => ({ text, startMs: 0, endMs: 0 })))
  const runs: string[][] = []
  words.forEach((word, i) => { if (words[i - 1]?.glue) runs.at(-1)!.push(word.text); else runs.push([word.text]) })
  return runs.map((run) => run.join(run.join(' ').length <= 16 ? '\u00a0' : ' ')).join(' ')
}

/** At most this many scenes of a reel are cards, and never three in a row. */
export const cardsMax = (scenes: number) => Math.floor(scenes / 2)

/** Marks the word whose page stands on a card: the first number of the scene, else its first word. */
const onCard = (words: readonly CaptionWord[]): CaptionWord[] => {
  const at = Math.max(0, words.findIndex((word) => /\d/.test(word.text)))
  return words.map((word, i) => (i === at ? { ...word, card: true } : word))
}

/**
 * Motion and transitions are the script's own; `calm` brings a sensitive story's words in quietly. With `words` the
 * spoken words are the only text: no titles, a card scene keeps just its ground, and who made what stands faint at the bottom.
 */
export function buildReelDoc(told: readonly ReelPart[], options: {
  voiceName: string; ratePct: number; calm: boolean; source: string; look: Pick<CardLook, 'colors' | 'font' | 'locale'>; music?: { assetId: string; durationMs: number } | null
  words?: CaptionLook
}): VideoDoc {
  const big = options.words
  const parts = big ? told.map((part): ReelPart => ({ ...part, scene: { ...part.scene, transition: 'none' } })) : told
  const spans = sceneSpans(parts)
  const clips: Clip[] = []
  const audio: AudioItem[] = []
  const texts: TextItem[] = []
  let cards = 0
  let marked = 0
  /** Each clip's credit, by the clip's place in `clips`. */
  const credits = new Map<number, string>()
  const words: CaptionWord[] = []
  const behind = backdrops(parts)
  let at = 0
  let labelY = TITLE_TOP + LABEL_GAP
  parts.forEach((part, index) => {
    const { scene } = part
    const span = spans[index]
    const { card } = part.visuals
    const isLast = index === parts.length - 1
    const title = big || isLast && options.source && /^(sumber|source)\b/i.test(scene.onScreen) || part.visuals.shots.some(({ untitled }) => untitled) ? '' : scene.onScreen
    const spoken = lineWords(part.voice.words.map((word) => ({ ...word, startMs: word.startMs + at, endMs: word.endMs + at })))
    // A transition runs into the start of the next scene, so the clip before it lasts that much longer. A scene that
    // comes in with a plain cut takes nothing, or every picture after it would fall behind its voice.
    const over = index < parts.length - 1 && parts[index + 1].scene.transition !== 'none' ? TRANSITION_MS : 0
    const first = clips.length
    // Through black or white the screen is empty for a moment, and so is a card that has lost its words while the next
    // scene still slides in. The layers of a card that comes in don't slide with its ground.
    const fades = scene.transition === 'fadeBlack' || scene.transition === 'fadeWhite' || (scene.transition !== 'none' && !!(card || parts[index - 1]?.visuals.card))
    const kind = index === 0 ? 'none' : fades ? 'fade' : scene.transition
    const transition = { kind, durationMs: TRANSITION_MS, noSliver: true } satisfies Clip['transition']
    const look = { ...options.look, calm: options.calm }
    // The title, set before the pictures: a frame for a wide photo starts under it.
    let item: TextItem | null = null
    let frameTop = FRAME_TOP.untitled
    const shots = card ? [] : shotsOf(part.visuals.shots, span, over, big && SUPER_STILL_MS)
    // Behind a card, and around a wide photo that stands in a frame.
    const film = !options.calm && (card || shots.some(({ visual }) => visual?.wide && 'aspect' in visual.wide)) ? behind(index, span + over) : null
    const labelAbove = !!card && isLast && !!options.source && !!film?.credit
    if (card) {
      // The card says it already; the source goes above it, where a picture has its credit, or under the film's.
      if (isLast) labelY = CREDIT_Y + (labelAbove ? LABEL_GAP : 0)
    } else if (title) {
      const shown = titleWindow(title, captionPages(spoken, CAPTIONS.wordsPerView), at, at + span, index === 0)
      if (shown) {
        item = newText(wholeNames(title), shown.startMs, shown.endMs - shown.startMs, {
          enter: options.calm ? 'fade' : index === 0 ? 'pop' : 'slideUp', exit: shown.endMs < at + span ? 'fade' : 'none', title: true,
          style: { ...TEXT_STYLE, size: index === 0 ? 0.088 : 0.07 },
        })
        const half = textHeight(item, '9:16') / 2
        item = { ...item, transform: { ...item.transform, y: TITLE_TOP + half } }
        if (isLast) labelY = TITLE_TOP + half * 2 + LABEL_GAP
        frameTop = Math.min(FRAME_TOP.most, Math.max(FRAME_TOP.least, (isLast && options.source ? labelY + LABEL_GAP : TITLE_TOP + half * 2 + FRAME_GAP)))
      }
    }
    if (card) {
      const layers = reelCard(card, { startMs: at, durationMs: span, overMs: over, words: spoken, labelAbove }, { ...look, variant: cards++, film: film?.media })
      const { look: dim } = layers
      clips.push(newClip(big && !film ? { kind: 'color', color: SUPER_GROUND } : layers.media, span + over, { transition, ...(film && dim && { look: dim, focus: film.focus, credit: film.credit, sourceUrl: film.sourceUrl }) }))
      if (film?.credit) credits.set(clips.length - 1, film.credit)
      if (!big) texts.push(...layers.texts)
    } else {
      let elapsed = 0
      shots.forEach(({ visual, ms, shot }, order) => {
        const durationMs = ms + (order === shots.length - 1 ? over : 0)
        // The film goes on where the shot before left it.
        const on = film && { ...film.media, trimStartMs: film.media.trimStartMs + Math.round(elapsed * film.media.speed) }
        const framing = { look: { ...frameLook({ ...look, variant: 0 }), plain: true as const, ...(on && { film: on }) }, top: frameTop }
        const drawn = mediaOf(visual, durationMs, clips.length, scene.motion, shot, framing)
        // Both makers stand on the picture: the photo's, and under it the film's behind it.
        const credit = [drawn.credit, drawn.frame?.film ? film?.credit : ''].filter(Boolean).join('\n')
        clips.push(newClip({ kind: 'color', color: '#000000' }, durationMs, { ...drawn, credit, transition: order ? { ...transition, kind: 'none' } : transition }))
        if (credit) credits.set(clips.length - 1, credit)
        elapsed += durationMs
      })
    }
    audio.push(newAudio('voice', part.voice.assetId, at, part.voice.durationMs, {
      voice: { name: options.voiceName, text: scene.voice, ...(scene.say === scene.voice ? {} : { say: scene.say }), ratePct: options.ratePct, clipId: clips[first].id },
    }))
    words.push(...(big && card && index > 0 && marked++ < CARD_PAGES_MAX ? onCard(spoken) : spoken))
    if (item) texts.push(item)
    at += span
  })
  if (options.source && spans.length) {
    const last = spans[spans.length - 1]
    texts.push(big ? newFaint(options.source, at - last, last, SOURCE_BOTTOM) : newText(options.source, at - last, last, {
      transform: { x: 0.5, y: labelY, scale: 1, rotation: 0, opacity: 0.95 }, enter: 'fade',
      style: { ...SMALL_STYLE, size: 0.034 },
    }))
  }
  // A credit changes where the picture does, halfway through a transition, not where the next clip starts to come in.
  const shown = clipSpans({ clips })
  for (const [index, credit] of credits) {
    const picture = pictureSpan(shown, index)
    texts.push((big ? newFaint : newCredit)(credit, picture.startMs, picture.endMs - picture.startMs))
  }
  // A track shorter than the reel starts again; it fades only at the reel's own start and end.
  const music = options.music
  if (music) audio.push(...playToEnd(newAudio('music', music.assetId, 0, Math.min(music.durationMs, at), { fadeInMs: MUSIC_FADE_IN_MS, volume: musicVolume(options.voiceName) }), music.durationMs, at, MUSIC_FADE_OUT_MS))
  const doc = emptyDoc('9:16')
  return { ...doc, clips, audio, texts, captions: { ...doc.captions, ...big, words } }
}
