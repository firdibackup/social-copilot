import type { AudioItem, CaptionWord, Clip, Motion, Overlay, TextItem, Transition, VideoDoc } from './doc'
import { emptyDoc, newAudio, newClip, CREDIT_Y, newCredit, newText, playToEnd, SMALL_STYLE, TEXT_STYLE, textHeight, TRANSITION_MS } from './defaults'
import type { ReelScene } from './options'
import { reelCard, type CardLook, type ReelCard } from './reel-cards'
import { clipSpans, pictureSpan } from './timeline'

/** A reel put together from its parts. Pure: the times come from the voice, everything else hangs on them. */

export interface ReelVisual {
  assetId: string
  kind: 'image' | 'video'
  /** 0 for a picture. */
  durationMs: number
  /** Shows the whole picture over a blurred copy, for a wide news photo. */
  whole: boolean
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
const SLOWEST = 0.5
const MOTIONS: Motion[] = ['zoomIn', 'panRight', 'zoomOut', 'panLeft']
/** How close the shots of one picture are. */
export const CLOSER_ZOOM = 1.35
const SHOT_ZOOMS = [1, CLOSER_ZOOM, 1.15]
/** The story's own photo stays whole: a crop would cut its watermark or pick out a phone number. */
const WHOLE_ZOOMS = [1, 1.18, 1.08]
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

/** How long each scene is on screen. */
export const sceneSpans = (parts: readonly { voice: { durationMs: number } }[]) =>
  parts.map((part, index) => part.voice.durationMs + (index === parts.length - 1 ? TAIL_MS : SCENE_GAP_MS))

/** The speed a video plays at to fill `ms`, or null when even slowed down it is too short. */
export function fillSpeed(durationMs: number, ms: number): number | null {
  if (durationMs >= ms) return 1
  const speed = durationMs / ms
  return speed >= SLOWEST ? Math.floor(speed * 100) / 100 : null
}

type Drawn = Pick<Clip, 'media' | 'motion' | 'fit' | 'focus' | 'zoom' | 'credit' | 'sourceUrl'>

function mediaOf(visual: ReelVisual | undefined, ms: number, order: number, wish: Motion, shot: number): Drawn {
  if (!visual) return { motion: 'none', fit: 'cover', focus: { x: 0.5, y: 0.5 }, zoom: 1, credit: '', sourceUrl: '', media: { kind: 'color', color: '#1c1f2a', to: '#0b0b12' } }
  const shared = {
    fit: visual.whole ? 'blur' as const : 'cover' as const, zoom: (visual.whole ? WHOLE_ZOOMS : SHOT_ZOOMS)[shot % SHOT_ZOOMS.length],
    credit: visual.credit, sourceUrl: visual.sourceUrl, focus: (shot && visual.close) || visual.focus,
  }
  // A still always moves, however quiet the script wants it; a whole one only nearer or farther, so no side of it goes.
  const moves = visual.whole ? MOTIONS.filter((motion) => motion.startsWith('zoom')) : MOTIONS
  if (visual.kind === 'image') return { ...shared, motion: shot || wish === 'none' || (visual.whole && !moves.includes(wish)) ? moves[order % moves.length] : wish, media: { kind: 'image', assetId: visual.assetId } }
  const speed = fillSpeed(visual.durationMs, ms) ?? SLOWEST
  // Past the title card many free videos open with, when there is film to spare. Silent: the narrator speaks.
  const trimStartMs = Math.min(2000, Math.max(0, Math.floor(visual.durationMs - ms * speed)))
  return { ...shared, motion: 'none', media: { kind: 'video', assetId: visual.assetId, trimStartMs, speed, volume: 0 } }
}

interface Shot { visual: ReelVisual | undefined; ms: number; shot: number }

/** A scene cut into shots: its pictures share the time, and one that would stand still too long is cut to a closer look. */
export function shotsOf(visuals: readonly ReelVisual[], span: number, over: number): Shot[] {
  const parts = Math.max(1, visuals.length)
  return Array.from({ length: parts }, (_, part) => {
    const visual = visuals[part] as ReelVisual | undefined
    const from = Math.round(span * part / parts)
    const ms = Math.round(span * (part + 1) / parts) - from
    const count = visual?.kind === 'image' ? Math.ceil((ms + (part === parts - 1 ? over : 0)) / STILL_MS) : 1
    return Array.from({ length: count }, (_, shot) => ({ visual, shot, ms: Math.round(ms * (shot + 1) / count) - Math.round(ms * shot / count) }))
  }).flat()
}

/** At most this many scenes of a reel are cards, and never three in a row. */
export const cardsMax = (scenes: number) => Math.floor(scenes / 2)

/** Motion and transitions are the script's own; `calm` brings a sensitive story's words in quietly. */
export function buildReelDoc(parts: readonly ReelPart[], options: {
  voiceName: string; ratePct: number; calm: boolean; source: string; look: Pick<CardLook, 'colors' | 'font' | 'locale'>; music?: { assetId: string; durationMs: number } | null
}): VideoDoc {
  const spans = sceneSpans(parts)
  const clips: Clip[] = []
  const audio: AudioItem[] = []
  const texts: TextItem[] = []
  const overlays: Overlay[] = []
  let cards = 0
  /** Each clip's credit, by the clip's place in `clips`. */
  const credits = new Map<number, string>()
  const words: CaptionWord[] = []
  let at = 0
  let labelY = TITLE_TOP + LABEL_GAP
  parts.forEach((part, index) => {
    const { scene } = part
    const span = spans[index]
    const { card } = part.visuals
    const isLast = index === parts.length - 1
    const title = isLast && options.source && /^(sumber|source)\b/i.test(scene.onScreen) || part.visuals.shots.some(({ untitled }) => untitled) ? '' : scene.onScreen
    // A transition runs into the start of the next scene, so the clip before it lasts that much longer. A scene that
    // comes in with a plain cut takes nothing, or every picture after it would fall behind its voice.
    const over = index < parts.length - 1 && parts[index + 1].scene.transition !== 'none' ? TRANSITION_MS : 0
    const first = clips.length
    const transition = { kind: index === 0 ? 'none' : scene.transition, durationMs: TRANSITION_MS } satisfies { kind: Transition; durationMs: number }
    if (card) {
      const layers = reelCard(card, { startMs: at, durationMs: span }, { ...options.look, calm: options.calm, variant: cards++ })
      clips.push(newClip(layers.media, span + over, { transition }))
      texts.push(...layers.texts)
      overlays.push(...layers.overlays)
    } else {
      const shots = shotsOf(part.visuals.shots, span, over)
      shots.forEach(({ visual, ms, shot }, order) => {
        const durationMs = ms + (order === shots.length - 1 ? over : 0)
        clips.push(newClip({ kind: 'color', color: '#000000' }, durationMs, { ...mediaOf(visual, durationMs, clips.length, scene.motion, shot), transition: order ? { ...transition, kind: 'none' } : transition }))
        if (visual?.credit) credits.set(clips.length - 1, visual.credit)
      })
    }
    audio.push(newAudio('voice', part.voice.assetId, at, part.voice.durationMs, {
      voice: { name: options.voiceName, text: scene.voice, ...(scene.say === scene.voice ? {} : { say: scene.say }), ratePct: options.ratePct, clipId: clips[first].id },
    }))
    words.push(...part.voice.words.map((word) => ({ ...word, startMs: word.startMs + at, endMs: word.endMs + at })))
    if (card) {
      // The card says it already; the source goes above it, where a picture has its credit.
      if (isLast) labelY = CREDIT_Y
    } else if (title) {
      const item = newText(title, at, span, {
        enter: options.calm ? 'fade' : index === 0 ? 'pop' : 'slideUp',
        style: { ...TEXT_STYLE, size: index === 0 ? 0.088 : 0.07 },
      })
      const half = textHeight(item, '9:16') / 2
      texts.push({ ...item, transform: { ...item.transform, y: TITLE_TOP + half } })
      if (isLast) labelY = TITLE_TOP + half * 2 + LABEL_GAP
    }
    at += span
  })
  if (options.source && spans.length) {
    const last = spans[spans.length - 1]
    texts.push(newText(options.source, at - last, last, {
      transform: { x: 0.5, y: labelY, scale: 1, rotation: 0, opacity: 0.95 }, enter: 'fade',
      style: { ...SMALL_STYLE, size: 0.034 },
    }))
  }
  // A credit changes where the picture does, halfway through a transition, not where the next clip starts to come in.
  const shown = clipSpans({ clips })
  for (const [index, credit] of credits) {
    const picture = pictureSpan(shown, index)
    texts.push(newCredit(credit, picture.startMs, picture.endMs - picture.startMs))
  }
  // A track shorter than the reel starts again; it fades only at the reel's own start and end.
  const music = options.music
  if (music) audio.push(...playToEnd(newAudio('music', music.assetId, 0, Math.min(music.durationMs, at), { fadeInMs: MUSIC_FADE_IN_MS, volume: musicVolume(options.voiceName) }), music.durationMs, at, MUSIC_FADE_OUT_MS))
  const doc = emptyDoc('9:16')
  return { ...doc, clips, audio, texts, overlays, captions: { ...doc.captions, words } }
}
