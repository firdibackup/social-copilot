import type { AudioItem, CaptionWord, Clip, Motion, TextItem, Transition, VideoDoc } from './doc'
import { emptyDoc, newAudio, newClip, newCredit, newText, TEXT_STYLE, TRANSITION_MS } from './defaults'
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
}
export interface ReelPart {
  scene: Pick<ReelScene, 'voice' | 'say' | 'onScreen' | 'motion' | 'transition'>
  voice: { assetId: string; durationMs: number; words: CaptionWord[] }
  visuals: ReelVisual[]
}

/** A breath between two scenes, and a moment to look at the last one. */
export const SCENE_GAP_MS = 250
const TAIL_MS = 900
/** A scene longer than this shows two pictures when it has them. */
const TWO_SHOTS_MS = 5200
const SLOWEST = 0.5
const MOTIONS: Motion[] = ['zoomIn', 'panRight', 'zoomOut', 'panLeft']
const CARDS = ['#14213d', '#1b4332', '#3c1642', '#5f0f40', '#0b3954']

/** How long each scene is on screen. */
export const sceneSpans = (parts: readonly { voice: { durationMs: number } }[]) =>
  parts.map((part, index) => part.voice.durationMs + (index === parts.length - 1 ? TAIL_MS : SCENE_GAP_MS))

/** The speed a video plays at to fill `ms`, or null when even slowed down it is too short. */
export function fillSpeed(durationMs: number, ms: number): number | null {
  if (durationMs >= ms) return 1
  const speed = durationMs / ms
  return speed >= SLOWEST ? Math.floor(speed * 100) / 100 : null
}

function mediaOf(visual: ReelVisual | undefined, ms: number, order: number, wish: Motion | null): Pick<Clip, 'media' | 'motion' | 'fit' | 'focus' | 'credit' | 'sourceUrl'> {
  const plain = { motion: 'none' as Motion, fit: 'cover' as const, focus: { x: 0.5, y: 0.5 }, credit: '', sourceUrl: '' }
  if (!visual) return { ...plain, media: { kind: 'color', color: CARDS[order % CARDS.length] } }
  const shared = { fit: visual.whole ? 'blur' as const : 'cover' as const, focus: visual.focus, credit: visual.credit, sourceUrl: visual.sourceUrl }
  if (visual.kind === 'image') return { ...shared, motion: wish ?? MOTIONS[order % MOTIONS.length], media: { kind: 'image', assetId: visual.assetId } }
  const speed = fillSpeed(visual.durationMs, ms) ?? SLOWEST
  // Past the title card many free videos open with, when there is film to spare. Silent: the narrator speaks.
  const trimStartMs = Math.max(0, Math.min(2000, Math.floor(visual.durationMs - ms * speed)))
  return { ...shared, motion: 'none', media: { kind: 'video', assetId: visual.assetId, trimStartMs, speed, volume: 0 } }
}

/** Motion and transitions are the script's own; `calm` brings a sensitive story's words in quietly. */
export function buildReelDoc(parts: readonly ReelPart[], options: { voiceName: string; ratePct: number; calm: boolean; source: string }): VideoDoc {
  const spans = sceneSpans(parts)
  const clips: Clip[] = []
  const audio: AudioItem[] = []
  const texts: TextItem[] = []
  const words: CaptionWord[] = []
  let at = 0
  parts.forEach((part, index) => {
    const { scene } = part
    const span = spans[index]
    const shots = part.visuals.length > 1 && span > TWO_SHOTS_MS ? [Math.round(span / 2), span - Math.round(span / 2)] : [span]
    // A transition runs into the start of the next scene, so the clip before it lasts that much longer.
    const over = index < parts.length - 1 ? TRANSITION_MS : 0
    const first = clips.length
    let shotAt = at
    shots.forEach((length, shot) => {
      const visual = part.visuals[shot]
      const durationMs = length + (shot === shots.length - 1 ? over : 0)
      const kind: Transition = index === 0 || shot > 0 ? 'none' : scene.transition
      clips.push(newClip({ kind: 'color', color: '#000000' }, durationMs, { ...mediaOf(visual, durationMs, clips.length, shot === 0 ? scene.motion : null), transition: { kind, durationMs: TRANSITION_MS } }))
      if (visual?.credit) texts.push(newCredit(visual.credit, shotAt, length))
      shotAt += length
    })
    audio.push(newAudio('voice', part.voice.assetId, at, part.voice.durationMs, {
      voice: { name: options.voiceName, text: scene.voice, ...(scene.say === scene.voice ? {} : { say: scene.say }), ratePct: options.ratePct, clipId: clips[first].id },
    }))
    words.push(...part.voice.words.map((word) => ({ ...word, startMs: word.startMs + at, endMs: word.endMs + at })))
    // On a card the words are the picture: bigger, and in the middle.
    const card = !part.visuals.length
    if (scene.onScreen) texts.push(newText(scene.onScreen, at, span, {
      transform: { x: 0.5, y: card ? 0.42 : 0.25, scale: 1, rotation: 0, opacity: 1 }, enter: options.calm ? 'fade' : index === 0 ? 'pop' : 'slideUp',
      style: { ...TEXT_STYLE, size: card ? 0.12 : index === 0 ? 0.088 : 0.07, stroke: { color: '#000000', width: 0.004 } },
    }))
    at += span
  })
  if (options.source && spans.length) {
    const last = spans[spans.length - 1]
    texts.push(newText(options.source, at - last, last, {
      transform: { x: 0.5, y: 0.36, scale: 1, rotation: 0, opacity: 0.95 }, enter: 'fade', style: { ...TEXT_STYLE, size: 0.034, weight: 600 },
    }))
  }
  const doc = emptyDoc('9:16')
  return { ...doc, clips, audio, texts, captions: { ...doc.captions, words } }
}
