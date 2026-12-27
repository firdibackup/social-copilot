import type { AudioItem, CaptionWord, Clip, Motion, TextItem, Transition, VideoDoc } from './doc'
import { emptyDoc, newAudio, newClip, newCredit, newText, PLAIN_LOOK, TEXT_STYLE, textHeight, TRANSITION_MS } from './defaults'
import { bare } from './engine/words'
import type { ReelScene } from './options'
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
export const TWO_SHOTS_MS = 5200
const SLOWEST = 0.5
const MOTIONS: Motion[] = ['zoomIn', 'panRight', 'zoomOut', 'panLeft']
const CARDS = [['#14213d', '#3a5a98'], ['#1b4332', '#40916c'], ['#3c1642', '#8a3d8f'], ['#5f0f40', '#a4243b'], ['#0b3954', '#1f7a8c']]
const CARD_LOOK = { ...PLAIN_LOOK, brightness: -80, blur: 60 }
/** A picture that comes back is shown closer. Its focus stays: to one side of it the subject falls off the picture. */
const AGAIN_ZOOM = 1.35
const MUSIC_FADE_IN_MS = 800
const MUSIC_FADE_OUT_MS = 1500

/** Titles hang from this height, clear of the credit above them however many lines they take. */
const TITLE_TOP = 0.19
const LABEL_GAP = 0.035

/** The words of a card's voice without the part with the number that already stands there in big letters. */
export function withoutTitle(words: readonly CaptionWord[], title: string): CaptionWord[] {
  const shown = title.split(/\s+/).map(bare).filter(Boolean)
  const said = words.map((word) => bare(word.text))
  let run = { from: 0, length: 0 }
  for (let from = 0; from < said.length; from++) {
    for (let start = 0; start < shown.length; start++) {
      let length = 0
      while (said[from + length] && said[from + length] === shown[start + length]) length++
      if (length > run.length && /\d/.test(said.slice(from, from + length).join(''))) run = { from, length }
    }
  }
  return words.filter((_, index) => index < run.from || index >= run.from + run.length)
}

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
  const shared = {
    fit: visual.whole && !again ? 'blur' as const : 'cover' as const, zoom: again ? AGAIN_ZOOM : 1, credit: visual.credit, sourceUrl: visual.sourceUrl,
    focus: visual.focus,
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

/** The same picture is in at most this many clips of a reel, the blurred ones behind a card included. */
const USES_MAX = 2

type Shown = readonly (readonly ReelVisual[])[]
const uses = (scenes: Shown, assetId: string) => scenes.flat().filter((visual) => visual.assetId === assetId).length

/** This picture for a scene, cropped another way when the reel had it before. null: seen often enough, or next to this scene. */
export function showAgain(scenes: Shown, scene: number, visual: ReelVisual): ReelVisual | null {
  const again = uses(scenes, visual.assetId)
  const near = [scene - 1, scene, scene + 1].some((index) => scenes[index]?.some(({ assetId }) => assetId === visual.assetId))
  return near || again >= USES_MAX ? null : { ...visual, again }
}

/**
 * What goes into a scene no found picture fits: the story's own photo, a picture by AI, and for the end the picture the
 * reel opened with. null: only a blurred background is left, never a picture of something else.
 */
export function nextFill(
  scenes: Shown, scene: number, { photo, mayDraw, drawFirst }: { photo: ReelVisual | null; mayDraw: boolean; drawFirst: boolean },
): 'draw' | ReelVisual | null {
  if (mayDraw && drawFirst) return 'draw'
  const opening = scene === scenes.length - 1 && scene > 1 ? scenes[0][0] : undefined
  const back = (opening?.kind === 'image' && showAgain(scenes, scene, opening)) || (photo && showAgain(scenes, scene, photo))
  return back || (mayDraw ? 'draw' : null)
}

/** The picture shown least, for the dark, blurred background of a scene that has none of its own. */
export function behindWords(scenes: Shown, scene: number, spanMs: number): ReelVisual | null {
  return scenes.flat().filter((visual) => visual.kind === 'image' || fillSpeed(visual.durationMs, spanMs) !== null)
    .sort((a, b) => uses(scenes, a.assetId) - uses(scenes, b.assetId))
    .reduce<ReelVisual | null>((found, visual) => found ?? showAgain(scenes, scene, visual), null)
}

/** Motion and transitions are the script's own; `calm` brings a sensitive story's words in quietly. */
export function buildReelDoc(parts: readonly ReelPart[], options: {
  voiceName: string; ratePct: number; calm: boolean; source: string; music?: { assetId: string; durationMs: number } | null
}): VideoDoc {
  const spans = sceneSpans(parts)
  const clips: Clip[] = []
  const audio: AudioItem[] = []
  const texts: TextItem[] = []
  /** Each clip's credit, by the clip's place in `clips`. */
  const credits = new Map<number, string>()
  const words: CaptionWord[] = []
  let at = 0
  let labelY = TITLE_TOP + LABEL_GAP
  parts.forEach((part, index) => {
    const { scene } = part
    const span = spans[index]
    const { card, shots: visuals } = part.visuals
    const shots = !card && visuals.length > 1 && span > TWO_SHOTS_MS ? [Math.round(span / 2), span - Math.round(span / 2)] : [span]
    // A transition runs into the start of the next scene, so the clip before it lasts that much longer.
    const over = index < parts.length - 1 ? TRANSITION_MS : 0
    const first = clips.length
    shots.forEach((length, shot) => {
      const visual = visuals[shot]
      const durationMs = length + (shot === shots.length - 1 ? over : 0)
      const kind: Transition = index === 0 || shot > 0 ? 'none' : scene.transition
      clips.push(newClip({ kind: 'color', color: '#000000' }, durationMs, { ...mediaOf(visual, durationMs, clips.length, shot === 0 ? scene.motion : null), transition: { kind, durationMs: TRANSITION_MS }, ...(card && visual ? { look: { ...CARD_LOOK } } : {}) }))
      if (visual?.credit) credits.set(clips.length - 1, visual.credit)
    })
    audio.push(newAudio('voice', part.voice.assetId, at, part.voice.durationMs, {
      voice: { name: options.voiceName, text: scene.voice, ...(scene.say === scene.voice ? {} : { say: scene.say }), ratePct: options.ratePct, clipId: clips[first].id },
    }))
    words.push(...(card ? withoutTitle(part.voice.words, scene.onScreen) : part.voice.words).map((word) => ({ ...word, startMs: word.startMs + at, endMs: word.endMs + at })))
    // On a card the words are the picture: bigger, and in the middle.
    if (scene.onScreen) {
      const title = newText(scene.onScreen, at, span, {
        enter: options.calm ? 'fade' : index === 0 ? 'pop' : 'slideUp',
        style: { ...TEXT_STYLE, size: card ? 0.12 : index === 0 ? 0.088 : 0.07, stroke: { color: '#000000', width: 0.004 } },
      })
      const half = textHeight(title, '9:16') / 2
      const y = card ? 0.42 : TITLE_TOP + half
      texts.push({ ...title, transform: { ...title.transform, y } })
      if (index === parts.length - 1) labelY = card ? y - half - LABEL_GAP : y + half + LABEL_GAP
    }
    at += span
  })
  if (options.source && spans.length) {
    const last = spans[spans.length - 1]
    texts.push(newText(options.source, at - last, last, {
      transform: { x: 0.5, y: labelY, scale: 1, rotation: 0, opacity: 0.95 }, enter: 'fade',
      style: { ...TEXT_STYLE, size: 0.034, weight: 600, box: { color: '#171827', opacity: 0.6, radius: 0.01 } },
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
  for (let from = 0; music && music.durationMs > 0 && from < at; from += music.durationMs) {
    const durationMs = Math.min(music.durationMs, at - from)
    audio.push(newAudio('music', music.assetId, from, durationMs, {
      fadeInMs: from === 0 ? Math.min(MUSIC_FADE_IN_MS, durationMs) : 0, fadeOutMs: from + durationMs === at ? Math.min(MUSIC_FADE_OUT_MS, durationMs) : 0,
    }))
  }
  const doc = emptyDoc('9:16')
  return { ...doc, clips, audio, texts, captions: { ...doc.captions, words } }
}
