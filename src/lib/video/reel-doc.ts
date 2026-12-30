import { SUPERS_LOOKS, type AudioItem, type CaptionWord, type Clip, type Media, type Motion, type SupersLook, type TextItem, type VideoDoc } from './doc'
import { BACKDROP_BRIGHTNESS, frameLook, type CardLook } from './reel-look'
import { emptyDoc, newAudio, newClip, newCredit, newText, playToEnd, PLAIN_LOOK, SMALL_STYLE, SOURCE_Y, TRANSITION_MS } from './defaults'
import { lineWords } from './engine/captions'
import type { WideFit } from './engine/node/wide'
import type { ReelScene } from './options'
import { SUPERS_PRESETS } from './presets'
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
}
export interface ReelPart {
  scene: Pick<ReelScene, 'voice' | 'say' | 'motion' | 'transition' | 'mark'>
  voice: { assetId: string; durationMs: number; words: CaptionWord[] }
  /** None: the scene plays over a darkened film of the reel, or over a picture of the scene beside it. */
  visuals: readonly ReelVisual[]
}

/** A breath between two scenes, and a moment to look at the last one. */
export const SCENE_GAP_MS = 250
const TAIL_MS = 900
/** No shot stands longer than this (owner's rule, 28 Dec 2026), and a scene is cut about this often. */
export const STILL_MS = 4000
const SHOT_MS = 3200
const SLOWEST = 0.5
const MOTIONS: Motion[] = ['zoomIn', 'panRight', 'zoomOut', 'panLeft']
/** How close the shots of one picture are. */
export const CLOSER_ZOOM = 1.35
const SHOT_ZOOMS = [1, CLOSER_ZOOM, 1.15]
/** The story's own photo moves gently: close in, a watermark would go or a phone number stand out. */
const WHOLE_ZOOMS = [1, 1.18, 1.08]
/** A photo in a frame is cropped to it already, so it comes closer by less. */
const FRAMED_ZOOMS = [1, 1.08, 1.04]
/** A film jumps to another moment of itself, a little closer, so the jump looks meant. */
const FILM_ZOOMS = [1, 1.18, 1.08]
/** A sharp wide photo that fills the screen pans this far, in frame widths, without growing. */
const WIDE_TRAVEL = 0.35
/** Where the frame of a wide photo starts, as a share of the height. */
const FRAME_TOP = 0.27
const MUSIC_FADE_IN_MS = 800
const MUSIC_FADE_OUT_MS = 1500
/**
 * Music 18 to 22 dB under the voice while someone speaks. Measured in loudness (LUFS): the library's tracks are -16 to -17,
 * Ardi speaks at -17 and the other voices at -20 to -21; ducking takes 13 dB more off. A song's quiet parts fall 2 to 4 dB lower
 * in a finished reel, so this aims at the loud end.
 */
const musicVolume = (voice: string) => voice === 'id-ID-ArdiNeural' ? 0.52 : 0.37

/** How long each scene is on screen. */
export const sceneSpans = (parts: readonly { voice: { durationMs: number } }[]) =>
  parts.map((part, index) => part.voice.durationMs + (index === parts.length - 1 ? TAIL_MS : SCENE_GAP_MS))

/** How much of the video is film, 0..1; the rest is stills, a film darkened behind words not counted. */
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

/** A film behind the words alone or a framed photo. */
interface Film { media: Extract<Media, { kind: 'video' }>; focus: { x: number; y: number }; credit: string; sourceUrl: string }

/**
 * A film of the reel to play, darkened and silent, behind scene `scene` for `ms`: one the scenes beside it don't show,
 * then the one used least behind others, from later in it than where it plays in front. Null when none is long enough.
 */
function backdrops(parts: readonly ReelPart[]): (scene: number, ms: number) => Film | null {
  const films = [...new Map(parts.flatMap(({ visuals }) => visuals).filter((visual) => visual.kind === 'video').map((visual) => [visual.assetId, visual])).values()]
  const used = new Map<string, number>()
  return (scene, ms) => {
    const beside = new Set(parts.slice(Math.max(0, scene - 1), scene + 2).flatMap(({ visuals }) => visuals).map((visual) => visual.assetId))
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

interface Shot { visual: ReelVisual | undefined; ms: number; shot: number; /** How far into the scene's time for this picture it starts, and how long it is seen in all. */ at: number; of: number }

function mediaOf({ visual, ms, shot, at, of }: Shot, order: number, wish: Motion, frame: Omit<NonNullable<Clip['frame']>, 'aspect'>): Drawn {
  if (!visual) return { motion: 'none', fit: 'cover', focus: { x: 0.5, y: 0.5 }, zoom: 1, credit: '', sourceUrl: '', media: { kind: 'color', color: '#1c1f2a', to: '#0b0b12' } }
  const fills = !!visual.wide && 'fill' in visual.wide
  const framed = visual.wide && 'aspect' in visual.wide ? { ...frame, aspect: visual.wide.aspect } : null
  const zooms = framed ? FRAMED_ZOOMS : visual.whole ? WHOLE_ZOOMS : visual.kind === 'video' ? FILM_ZOOMS : SHOT_ZOOMS
  const shared = {
    fit: visual.whole && !visual.wide ? 'blur' as const : 'cover' as const, zoom: zooms[shot % zooms.length],
    credit: visual.credit, sourceUrl: visual.sourceUrl, focus: (shot && visual.close) || visual.focus,
    ...(framed && { frame: framed }),
  }
  // A still always moves, however quiet the script wants it; a whole one only nearer or farther, so no side of it goes.
  // A wide one that fills the screen goes across, one way and then back.
  const moves: Motion[] = fills ? ['panRight', 'panLeft'] : visual.whole ? MOTIONS.filter((motion) => motion.startsWith('zoom')) : MOTIONS
  if (visual.kind === 'image') return { ...shared, ...(fills && { travel: WIDE_TRAVEL }), motion: shot || wish === 'none' || (visual.whole && !moves.includes(wish)) ? moves[order % moves.length] : wish, media: { kind: 'image', assetId: visual.assetId } }
  const speed = fillSpeed(visual.durationMs, of) ?? SLOWEST
  const spare = Math.max(0, Math.floor(visual.durationMs - of * speed))
  // Past the title card many free videos open with, when there is film to spare; every later shot jumps further on in what
  // is left. Silent: the narrator speaks.
  const lead = Math.min(2000, spare)
  const trimStartMs = lead + Math.round(at * speed + (spare - lead) * at / of)
  return { ...shared, motion: 'none', media: { kind: 'video', assetId: visual.assetId, trimStartMs, speed, volume: 0 } }
}

/** A scene cut into shots: its pictures share the time, and each is cut every few seconds to a closer look or a later moment. */
export function shotsOf(visuals: readonly ReelVisual[], span: number, over: number): Shot[] {
  const parts = Math.max(1, visuals.length)
  return Array.from({ length: parts }, (_, part) => {
    const visual = visuals[part] as ReelVisual | undefined
    const from = Math.round(span * part / parts)
    const ms = Math.round(span * (part + 1) / parts) - from
    const seen = ms + (part === parts - 1 ? over : 0)
    const count = visual ? Math.max(1, Math.ceil(seen / STILL_MS), Math.round(seen / SHOT_MS)) : 1
    const cut = (shot: number) => Math.round(ms * shot / count)
    return Array.from({ length: count }, (_, shot) => ({ visual, shot, at: cut(shot), of: seen, ms: cut(shot + 1) - cut(shot) }))
  }).flat()
}

const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}%]+/gu, '')

/** The scene's words with what the big text needs to know: which ones are the hook, a chapter's name, or worth a colour. */
export function markWords(words: readonly CaptionWord[], mark: ReelScene['mark'] = {}): CaptionWord[] {
  const said = words.map((word) => bare(word.text))
  const keys = new Set((mark.keys ?? []).flatMap((key) => {
    const wanted = key.split(/\s+/).map(bare).filter(Boolean)
    const at = wanted.length ? said.findIndex((_, start) => wanted.every((word, i) => said[start + i] === word)) : -1
    return at < 0 ? [] : wanted.map((_, i) => at + i)
  }))
  return words.map((word, i) => ({
    ...word, ...(i < (mark.hook ?? 0) && { hook: true as const }), ...(i < (mark.chapter ?? 0) && { bab: true as const }), ...(keys.has(i) && { key: true as const }),
  }))
}

/** The picture of the nearest scene that has one, for a scene without: the one before it first. */
function neighbour(parts: readonly ReelPart[], scene: number): ReelVisual | undefined {
  for (let far = 1; far < parts.length; far++) {
    const near = parts[scene - far]?.visuals.at(-1) ?? parts[scene + far]?.visuals[0]
    if (near) return near
  }
}

/** Motion and transitions come with the script. `style`: how the spoken words stand on the screen. */
export function buildReelDoc(parts: readonly ReelPart[], options: {
  voiceName: string; ratePct: number; calm: boolean; source: string; style: SupersLook; look: Pick<CardLook, 'colors' | 'font' | 'locale'>; music?: { assetId: string; durationMs: number } | null
}): VideoDoc {
  const spans = sceneSpans(parts)
  const clips: Clip[] = []
  const audio: AudioItem[] = []
  const texts: TextItem[] = []
  /** Each clip's credit, by the clip's place in `clips`. */
  const credits = new Map<number, string>()
  const words: CaptionWord[] = []
  const behind = backdrops(parts)
  const colors = { ...frameLook({ ...options.look, calm: options.calm, variant: 0 }), plain: true as const, top: FRAME_TOP }
  let at = 0
  parts.forEach((part, index) => {
    const { scene } = part
    const span = spans[index]
    // A transition runs into the start of the next scene, so the clip before it lasts that much longer. A scene that
    // comes in with a plain cut takes nothing, or every picture after it would fall behind its voice.
    const over = index < parts.length - 1 && parts[index + 1].scene.transition !== 'none' ? TRANSITION_MS : 0
    const first = clips.length
    const transition = { kind: index === 0 ? 'none' : scene.transition, durationMs: TRANSITION_MS, noSliver: true } satisfies Clip['transition']
    const own = part.visuals
    const framed = own.some(({ wide }) => wide && 'aspect' in wide)
    // Under the words of a scene without a picture, and around a wide photo that stands in a frame.
    const film = !options.calm && (!own.length || framed) ? behind(index, span + over) : null
    if (film && !own.length) {
      clips.push(newClip(film.media, span + over, { transition, look: { ...PLAIN_LOOK, brightness: BACKDROP_BRIGHTNESS }, focus: film.focus, credit: film.credit, sourceUrl: film.sourceUrl }))
      if (film.credit) credits.set(first, film.credit)
    } else {
      const borrowed = own.length ? undefined : neighbour(parts, index)
      const shots = shotsOf(borrowed ? [borrowed] : own, span, over)
      let elapsed = 0
      shots.forEach((one, order) => {
        const last = order === shots.length - 1
        // The film goes on where the shot before left it.
        const on = film && { ...film.media, trimStartMs: film.media.trimStartMs + Math.round(elapsed * film.media.speed) }
        // A borrowed picture starts from another cut than it has in its own scene.
        const drawn = mediaOf(borrowed ? { ...one, shot: one.shot + 1 } : one, clips.length, scene.motion, { ...colors, ...(on && { film: on }) })
        // Both makers stand on the picture: the photo's, and under it the film's behind it.
        const credit = [drawn.credit, drawn.frame?.film ? film?.credit : ''].filter(Boolean).join('\n')
        const durationMs = one.ms + (last ? over : 0)
        clips.push(newClip({ kind: 'color', color: '#000000' }, durationMs, { ...drawn, credit, transition: order ? { ...transition, kind: 'none' } : transition }))
        if (credit) credits.set(clips.length - 1, credit)
        elapsed += durationMs
      })
    }
    audio.push(newAudio('voice', part.voice.assetId, at, part.voice.durationMs, {
      voice: { name: options.voiceName, text: scene.voice, ...(scene.say === scene.voice ? {} : { say: scene.say }), ratePct: options.ratePct, clipId: clips[first].id },
    }))
    words.push(...lineWords(markWords(part.voice.words, scene.mark).map((word) => ({ ...word, startMs: word.startMs + at, endMs: word.endMs + at }))))
    at += span
  })
  if (options.source && spans.length) {
    const last = spans[spans.length - 1]
    texts.push(newText(options.source, at - last, last, {
      transform: { x: 0.5, y: SOURCE_Y, scale: 1, rotation: 0, opacity: 0.7 }, enter: 'fade', style: { ...SMALL_STYLE, size: 0.026 },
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
  const { look } = SUPERS_PRESETS[SUPERS_LOOKS.indexOf(options.style)]
  return { ...doc, clips, audio, texts, captions: { ...doc.captions, ...look, words } }
}
