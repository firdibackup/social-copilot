import type { AudioItem, CaptionWord, Clip, Motion, TextItem, Transition, VideoDoc } from './doc'
import { emptyDoc, newAudio, newClip, newCredit, newText, PLAIN_LOOK, TEXT_STYLE, TRANSITION_MS } from './defaults'
import type { ReelScene } from './options'

/** A reel put together from its parts. Pure: the times come from the voice, everything else hangs on them. */

export interface ReelVisual {
  assetId: string
  kind: 'image' | 'video'
  /** 0 for a picture. */
  durationMs: number
  /** Shows the whole picture over a blurred copy, for a wide news photo. */
  whole: boolean
  focus: { x: number; y: number }
  credit: string
  sourceUrl: string
  /** How often the reel showed this file before: every time it comes back it is cropped another way. */
  again?: number
}
/** What one scene shows. On a card the words are the picture, over a dark, blurred one of the same reel. */
export interface SceneVisuals { card: boolean; shots: ReelVisual[] }
export interface ReelPart {
  scene: Pick<ReelScene, 'voice' | 'say' | 'onScreen' | 'motion' | 'transition'>
  voice: { assetId: string; durationMs: number; words: CaptionWord[] }
  visuals: SceneVisuals
}

/** A breath between two scenes, and a moment to look at the last one. */
export const SCENE_GAP_MS = 250
const TAIL_MS = 900
/** A scene longer than this shows two pictures when it has them. */
const TWO_SHOTS_MS = 5200
const SLOWEST = 0.5
const MOTIONS: Motion[] = ['zoomIn', 'panRight', 'zoomOut', 'panLeft']
const CARDS = [['#14213d', '#3a5a98'], ['#1b4332', '#40916c'], ['#3c1642', '#8a3d8f'], ['#5f0f40', '#a4243b'], ['#0b3954', '#1f7a8c']]
const CARD_LOOK = { ...PLAIN_LOOK, brightness: -80, blur: 60 }
/** How a picture that comes back differs from the time before: closer, and to one side. */
const CROPS = [{ zoom: 1, shift: 0 }, { zoom: 1.4, shift: -0.22 }, { zoom: 1.4, shift: 0.22 }, { zoom: 1.75, shift: 0 }]
const MUSIC_FADE_IN_MS = 800
const MUSIC_FADE_OUT_MS = 1500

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

function mediaOf(visual: ReelVisual | undefined, ms: number, order: number, wish: Motion | null): Drawn {
  if (!visual) {
    const [color, to] = CARDS[order % CARDS.length]
    return { motion: 'none', fit: 'cover', focus: { x: 0.5, y: 0.5 }, zoom: 1, credit: '', sourceUrl: '', media: { kind: 'color', color, to } }
  }
  const again = visual.again ?? 0
  const { zoom, shift } = CROPS[again % CROPS.length]
  const shared = {
    fit: visual.whole && !again ? 'blur' as const : 'cover' as const, zoom, credit: visual.credit, sourceUrl: visual.sourceUrl,
    focus: { x: Math.min(1, Math.max(0, visual.focus.x + shift)), y: visual.focus.y },
  }
  if (visual.kind === 'image') return { ...shared, motion: wish ?? MOTIONS[order % MOTIONS.length], media: { kind: 'image', assetId: visual.assetId } }
  const speed = fillSpeed(visual.durationMs, ms) ?? SLOWEST
  const spare = Math.max(0, Math.floor(visual.durationMs - ms * speed))
  // Past the title card many free videos open with, when there is film to spare; its end when it comes back. Silent: the narrator speaks.
  const trimStartMs = again ? spare : Math.min(2000, spare)
  return { ...shared, motion: 'none', media: { kind: 'video', assetId: visual.assetId, trimStartMs, speed, volume: 0 } }
}

/** Scenes that may be a card: the script's own wish, never two in a row, and never the opening. */
export function cardScenes(scenes: readonly Pick<ReelScene, 'picture' | 'onScreen'>[], sensitive: boolean): boolean[] {
  let left = sensitive ? 2 : 1
  let before = true
  return scenes.map(({ picture, onScreen }, index) => {
    before = !before && left > 0 && index > 0 && picture === 'kartu_teks' && onScreen !== ''
    if (before) left--
    return before
  })
}

/** The story's own photo comes back at most this often before a picture is drawn. */
const PHOTO_USES = 2

/**
 * What goes into a scene nothing was found for: the story's photo once more, a picture by AI, or any picture the reel
 * already has. A picture of the scene next to it only when there is no other. null: this reel has no picture at all.
 */
export function nextFill(
  scenes: readonly (readonly ReelVisual[])[], scene: number, spanMs: number,
  { photoId, mayDraw, drawFirst }: { photoId: string | null; mayDraw: boolean; drawFirst: boolean },
): 'draw' | ReelVisual | null {
  if (mayDraw && drawFirst) return 'draw'
  const uses = new Map<string, { visual: ReelVisual; times: number; near: boolean }>()
  scenes.forEach((shots, index) => shots.forEach((visual) => {
    const known = uses.get(visual.assetId) ?? { visual, times: 0, near: false }
    uses.set(visual.assetId, { visual: known.visual, times: known.times + 1, near: known.near || Math.abs(index - scene) === 1 })
  }))
  const again = ({ visual, times }: { visual: ReelVisual; times: number }): ReelVisual => ({ ...visual, again: times })
  // The end goes back to the picture the reel opened with.
  const opening = scene === scenes.length - 1 && scene > 1 ? uses.get(scenes[0][0]?.assetId ?? '') : undefined
  if (opening && !opening.near && opening.visual.kind === 'image') return again(opening)
  const photo = photoId === null ? undefined : uses.get(photoId)
  if (photo && !photo.near && photo.times < PHOTO_USES) return again(photo)
  if (mayDraw) return 'draw'
  const [best] = [...uses.values()].filter(({ visual }) => visual.kind === 'image' || fillSpeed(visual.durationMs, spanMs) !== null)
    .sort((a, b) => Number(a.near) - Number(b.near) || a.times - b.times)
  return best ? again(best) : null
}

/** Motion and transitions are the script's own; `calm` brings a sensitive story's words in quietly. */
export function buildReelDoc(parts: readonly ReelPart[], options: {
  voiceName: string; ratePct: number; calm: boolean; source: string; music?: { assetId: string; durationMs: number } | null
}): VideoDoc {
  const spans = sceneSpans(parts)
  const clips: Clip[] = []
  const audio: AudioItem[] = []
  const texts: TextItem[] = []
  const words: CaptionWord[] = []
  let at = 0
  parts.forEach((part, index) => {
    const { scene } = part
    const span = spans[index]
    const { card, shots: visuals } = part.visuals
    const shots = !card && visuals.length > 1 && span > TWO_SHOTS_MS ? [Math.round(span / 2), span - Math.round(span / 2)] : [span]
    // A transition runs into the start of the next scene, so the clip before it lasts that much longer.
    const over = index < parts.length - 1 ? TRANSITION_MS : 0
    const first = clips.length
    let shotAt = at
    shots.forEach((length, shot) => {
      const visual = visuals[shot]
      const durationMs = length + (shot === shots.length - 1 ? over : 0)
      const kind: Transition = index === 0 || shot > 0 ? 'none' : scene.transition
      clips.push(newClip({ kind: 'color', color: '#000000' }, durationMs, { ...mediaOf(visual, durationMs, clips.length, shot === 0 ? scene.motion : null), transition: { kind, durationMs: TRANSITION_MS }, ...(card && visual ? { look: { ...CARD_LOOK } } : {}) }))
      if (visual?.credit) texts.push(newCredit(visual.credit, shotAt, length))
      shotAt += length
    })
    audio.push(newAudio('voice', part.voice.assetId, at, part.voice.durationMs, {
      voice: { name: options.voiceName, text: scene.voice, ...(scene.say === scene.voice ? {} : { say: scene.say }), ratePct: options.ratePct, clipId: clips[first].id },
    }))
    words.push(...part.voice.words.map((word) => ({ ...word, startMs: word.startMs + at, endMs: word.endMs + at })))
    // On a card the words are the picture: bigger, and in the middle.
    if (scene.onScreen) texts.push(newText(scene.onScreen, at, span, {
      transform: { x: 0.5, y: card ? 0.42 : 0.25, scale: 1, rotation: 0, opacity: 1 }, enter: options.calm ? 'fade' : index === 0 ? 'pop' : 'slideUp',
      style: { ...TEXT_STYLE, size: card ? 0.12 : index === 0 ? 0.088 : 0.07, stroke: { color: '#000000', width: 0.004 } },
    }))
    at += span
  })
  if (options.source && spans.length) {
    const last = spans[spans.length - 1]
    texts.push(newText(options.source, at - last, last, {
      transform: { x: 0.5, y: 0.36, scale: 1, rotation: 0, opacity: 0.95 }, enter: 'fade',
      style: { ...TEXT_STYLE, size: 0.034, weight: 600, box: { color: '#171827', opacity: 0.6, radius: 0.01 } },
    }))
  }
  // A track shorter than the reel starts again; it fades only at the reel's own start and end.
  const music = options.music
  for (let from = 0; music && music.durationMs > 0 && from < at; from += music.durationMs) {
    const durationMs = Math.min(music.durationMs, at - from)
    audio.push(newAudio('music', music.assetId, from, durationMs, {
      fadeInMs: from === 0 ? Math.min(MUSIC_FADE_IN_MS, durationMs) : 0, fadeOutMs: from + durationMs === at ? Math.min(MUSIC_FADE_OUT_MS, durationMs) : 0,
    }))
  }
  const doc = emptyDoc('9:16')
  return { ...doc, clips, audio, texts, captions: { ...doc.captions, words } }
}
