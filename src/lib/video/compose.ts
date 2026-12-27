import { CREDIT_Y, isCreditOf, newAudio, newClip, newCredit, newId, newOverlay, PHOTO_MS, textHeight } from './defaults'
import { VIDEO_MAX_MS, VIDEO_SIZES, type AudioItem, type CaptionWord, type Media, type TextItem, type VideoDoc } from './doc'
import { captionPages, clipSpans, retimeWords, trim } from './engine'
import type { VideoMedia } from './options'
import { docDurationMs } from './timeline'

/** What the editor's panels do to a document: a file put in it, a voice line made again, a subtitle rewritten. Pure. */

export interface SpokenPart { assetId: string; durationMs: number; words: CaptionWord[] }
type Added = { doc: VideoDoc; id: string }

/** A film longer than this comes in as its first seconds; its end can be dragged out. */
const FILM_MS = 6000

/** Two pictures at once each keep their own credit readable: the second goes on the next free line. */
const CREDIT_LINES = [CREDIT_Y, CREDIT_Y - 0.035, CREDIT_Y - 0.07, CREDIT_Y + 0.035, CREDIT_Y + 0.07]

function withCredit(doc: VideoDoc, texts: TextItem[], credit: string, startMs: number, durationMs: number): TextItem[] {
  if (!credit) return texts
  const item = newCredit(credit, startMs, durationMs)
  const others = texts.filter((other) => other.startMs < startMs + durationMs && other.startMs + other.durationMs > startMs)
  const half = textHeight(item, doc.ratio) / 2
  const y = CREDIT_LINES.find((line) => others.every((other) => Math.abs(other.transform.y - line) >= half + textHeight(other, doc.ratio) / 2)) ?? CREDIT_Y
  return [...texts, { ...item, transform: { ...item.transform, y } }]
}

const mediaOf = (file: VideoMedia, volume: number): Media => file.kind === 'video'
  ? { kind: 'video', assetId: file.id, trimStartMs: 0, speed: 1, volume } : { kind: 'image', assetId: file.id }
const lengthOf = (file: VideoMedia, room: number) => Math.min(file.kind === 'video' ? Math.min(FILM_MS, file.durationMs) : PHOTO_MS, room)

/**
 * Puts a file on the main track behind the clip at `atMs`, or for a `dropped` one at the nearest cut, with its credit
 * on screen. Null when the video is full.
 */
export function insertClip(doc: VideoDoc, file: VideoMedia, atMs: number, dropped = false): Added | null {
  const spans = clipSpans(doc)
  const durationMs = lengthOf(file, VIDEO_MAX_MS - (spans.at(-1)?.endMs ?? 0))
  if (durationMs < 200) return null
  const at = spans.findIndex((span) => atMs < (dropped ? (span.startMs + span.endMs) / 2 : span.endMs))
  const index = at < 0 ? spans.length : dropped ? at : at + 1
  const wide = file.width > 0 && file.width / file.height > 1.2 * (VIDEO_SIZES[doc.ratio].width / VIDEO_SIZES[doc.ratio].height)
  const clip = newClip(mediaOf(file, file.hasAudio ? 1 : 0), durationMs, { fit: wide ? 'blur' : 'cover', credit: file.credit, sourceUrl: file.sourceUrl })
  const clips = doc.clips.toSpliced(index, 0, clip)
  const next = shiftFrom(doc, spans[index]?.startMs ?? Infinity, durationMs)
  return { doc: { ...next, clips, texts: withCredit(doc, next.texts, file.credit, clipSpans({ clips })[index].startMs, durationMs) }, id: clip.id }
}

/** Puts a picture or film above the main track, in its own shape. */
export function insertOverlay(doc: VideoDoc, file: VideoMedia, atMs: number): Added {
  const canvas = VIDEO_SIZES[doc.ratio]
  const startMs = Math.min(Math.round(atMs), VIDEO_MAX_MS - 1000)
  const durationMs = lengthOf(file, VIDEO_MAX_MS - startMs)
  const width = 0.5
  const height = file.width > 0 ? Math.min(0.9, (width * canvas.width * file.height) / file.width / canvas.height) : 0.28
  const item = newOverlay(mediaOf(file, 0), startMs, durationMs, { width, height })
  return { doc: { ...doc, overlays: [...doc.overlays, item], texts: withCredit(doc, doc.texts, file.credit, startMs, durationMs) }, id: item.id }
}

/**
 * Gives a clip or overlay another file and keeps its place, length and look. The credit on screen goes with the picture:
 * the old one (`shown`) leaves this stretch, also when it ran on over the other half of a cut clip, and the new one takes it.
 */
export function replaceFile(doc: VideoDoc, id: string, file: VideoMedia, shown: string): VideoDoc {
  const put = <T extends { id: string }>(item: T): T => item.id !== id ? item : {
    ...item, media: mediaOf(file, 0), ...('credit' in item && { credit: file.credit, sourceUrl: file.sourceUrl }),
  }
  const next = { ...doc, clips: doc.clips.map(put), overlays: doc.overlays.map(put) }
  const spans = clipSpans(doc)
  const index = doc.clips.findIndex((clip) => clip.id === id)
  const overlay = doc.overlays.find((item) => item.id === id)
  if (shown === file.credit || (index < 0 && !overlay)) return next
  const from = overlay ? overlay.startMs : spans[index].startMs
  const to = overlay ? overlay.startMs + overlay.durationMs : spans[index + 1]?.startMs ?? spans[index].endMs
  const texts = doc.texts.flatMap((item) => {
    const end = item.startMs + item.durationMs
    if (!isCreditOf(item.text, shown) || end <= from || item.startMs >= to) return [item]
    return [{ ...item, durationMs: from - item.startMs }, { ...item, id: newId(), startMs: to, durationMs: end - to }].filter((part) => part.durationMs >= 200)
  })
  return { ...next, texts: withCredit(doc, texts, file.credit, from, to - from) }
}

export function insertAudio(doc: VideoDoc, role: AudioItem['role'], file: { assetId: string; durationMs: number }, atMs: number, extra: Partial<AudioItem> = {}): Added {
  const startMs = Math.min(Math.round(atMs), VIDEO_MAX_MS - 1000)
  const end = role === 'music' && doc.clips.length ? Math.max(docDurationMs(doc), startMs + 1000) : VIDEO_MAX_MS
  const item = newAudio(role, file.assetId, startMs, Math.min(file.durationMs, end - startMs), extra)
  return { doc: { ...doc, audio: [...doc.audio, item] }, id: item.id }
}

/** 'full': there is music up to the end, so another song takes its place instead of playing over it. */
export function musicRoom(doc: VideoDoc): { state: 'none' | 'part' | 'full'; endMs: number } {
  const endMs = Math.max(0, ...doc.audio.filter((item) => item.role === 'music').map((item) => item.startMs + item.durationMs))
  return { endMs, state: !endMs ? 'none' : endMs < docDurationMs({ ...doc, audio: [] }) - 1000 ? 'part' : 'full' }
}

/** Background music: from the start, after the song before it, or instead of it. */
export function insertMusic(doc: VideoDoc, file: { assetId: string; durationMs: number }, atMs?: number): Added {
  const { state, endMs } = musicRoom(doc)
  const swap = atMs === undefined && state === 'full'
  return insertAudio(swap ? { ...doc, audio: doc.audio.filter((item) => item.role !== 'music') } : doc, 'music', file, atMs ?? (swap ? 0 : endMs), { fadeInMs: 800, fadeOutMs: 1500 })
}

const songsOf = (doc: VideoDoc) => doc.audio.filter((item) => item.role === 'music').toSorted((a, b) => a.startMs + a.durationMs - b.startMs - b.durationMs)
const placeOf = (doc: VideoDoc) => songsOf(doc).map((item) => [item.id, item.startMs, item.durationMs, item.trimStartMs].join()).join('|')

/**
 * Music that played to the end of the video still does after a change to something else: it runs on in its file, starts
 * again when that is over, or stops earlier, and fades out at the new end. `before` are the documents the change may
 * have started from, because a drag always starts from the one it was picked up in.
 */
export function followMusic(before: readonly VideoDoc[], after: VideoDoc, lengthOf: (assetId: string) => number | undefined): VideoDoc {
  const place = placeOf(after)
  const from = before.find((doc) => placeOf(doc) === place)
  const songs = songsOf(after)
  const last = songs.at(-1)
  const endMs = docDurationMs(after)
  if (!last || !from?.clips.length || !after.clips.length || docDurationMs(from) === endMs || musicRoom(from).state !== 'full') return after
  const kept = songs.filter((item) => item.startMs <= endMs - 200)
  const tail = kept.at(-1)
  if (!tail) return after
  const whole = lengthOf(tail.assetId) ?? 0
  const run = Math.min(endMs - tail.startMs, Math.max(tail.durationMs, whole - tail.trimStartMs))
  const next = [...kept.slice(0, -1).map((item) => ({ ...item, durationMs: Math.min(item.durationMs, endMs - item.startMs) })), { ...tail, durationMs: run, fadeOutMs: 0 }]
  // Over and over a jingle of a few seconds is worse than silence.
  for (let at = tail.startMs + run; whole >= 5000 && at <= endMs - 200; at += whole) {
    next.push({ ...tail, id: newId(), startMs: at, trimStartMs: 0, durationMs: Math.min(whole, endMs - at), fadeInMs: 0, fadeOutMs: 0 })
  }
  const end = next[next.length - 1]
  next[next.length - 1] = { ...end, fadeOutMs: Math.min(last.fadeOutMs, end.durationMs) }
  return { ...after, audio: [...after.audio.filter((item) => item.role !== 'music'), ...next] }
}

/** A sentence nobody timed, such as one the owner recorded: its words share the length. */
export const evenWords = (text: string, durationMs: number): CaptionWord[] => retimeWords([{ text: '-', startMs: 0, endMs: durationMs }], text)

const withWords = (doc: VideoDoc, words: CaptionWord[]): VideoDoc => ({ ...doc, captions: { ...doc.captions, words: words.toSorted((a, b) => a.startMs - b.startMs) } })
const during = (word: CaptionWord, startMs: number, endMs: number) => (word.startMs + word.endMs) / 2 >= startMs && (word.startMs + word.endMs) / 2 < endMs
const placed = (words: readonly CaptionWord[], atMs: number) => words.map((word) => ({ ...word, startMs: word.startMs + atMs, endMs: word.endMs + atMs }))

/** Texts, overlays and free sounds from `fromMs` on move along when the main track grows or shrinks there. */
function shiftFrom(doc: VideoDoc, fromMs: number, byMs: number): VideoDoc {
  const move = <T extends { startMs: number }>(item: T): T => item.startMs < fromMs ? item : { ...item, startMs: Math.max(0, item.startMs + byMs) }
  if (!byMs || !Number.isFinite(fromMs)) return doc
  return withWords({
    ...doc, texts: doc.texts.map(move), overlays: doc.overlays.map(move), audio: doc.audio.map((item) => item.role === 'music' ? item : move(item)),
  }, doc.captions.words.map((word) => word.startMs < fromMs ? word : { ...word, startMs: word.startMs + byMs, endMs: word.endMs + byMs }))
}

/**
 * A new voice line at `atMs`, its words in the subtitles. For a scene that waits with a sentence (`clip.line`)
 * it starts with that clip, which then lasts at least as long as the voice and loses the sentence.
 */
export function insertVoice(doc: VideoDoc, spoken: SpokenPart, voice: NonNullable<AudioItem['voice']>, atMs: number, lengths: Readonly<Record<string, number>> = {}): Added {
  const span = voice.clipId ? clipSpans(doc).find((one) => one.clip.id === voice.clipId && one.clip.line) : undefined
  let base = doc
  if (span) {
    const { media, durationMs, id: clipId } = span.clip
    const by = Math.max(0, spoken.durationMs - durationMs)
    const clips = by ? trim(doc, clipId, 'end', by, media.kind === 'video' ? lengths[media.assetId] : undefined).clips : doc.clips
    base = { ...shiftFrom(doc, span.endMs, clips[span.index].durationMs - durationMs), clips: clips.map((clip) => clip.id === clipId ? { ...clip, line: undefined } : clip) }
  }
  const { doc: next, id } = insertAudio(base, 'voice', spoken, span ? span.startMs : atMs, { voice })
  const { startMs } = next.audio[next.audio.length - 1]
  return { doc: withWords(next, [...next.captions.words, ...placed(spoken.words, startMs)]), id }
}

/**
 * The line `id` spoken again. What follows it moves by the difference, and the clip under its end grows or shrinks
 * so the scene still lasts as long as its voice. `lengths` are the source lengths of the video files.
 */
export function replaceVoice(doc: VideoDoc, id: string, spoken: SpokenPart, voice: Omit<NonNullable<AudioItem['voice']>, 'clipId'>, lengths: Readonly<Record<string, number>> = {}): VideoDoc {
  const line = doc.audio.find((item) => item.id === id)
  if (!line) return doc
  const end = line.startMs + line.durationMs
  const kept = withWords(doc, doc.captions.words.filter((word) => !during(word, line.startMs, end)))
  const by = spoken.durationMs - line.durationMs
  const tied = Boolean(line.voice?.clipId)
  // The last clip that starts under the line; a gap of a breath between two scenes still belongs to this one.
  const under = tied ? clipSpans(doc).filter((span) => span.startMs < end - 200).at(-1) : undefined
  // Titles that stay up for the whole line keep doing so.
  const stretched = new Set(doc.texts.filter((item) => under && item.startMs >= line.startMs - 50 && item.startMs < end && item.startMs + item.durationMs >= end).map((item) => item.id))
  let next = kept
  if (under && by) {
    const { media } = under.clip
    const clips = trim(kept, under.clip.id, 'end', by, media.kind === 'video' ? lengths[media.assetId] : undefined).clips
    const grown = clips[under.index].durationMs - under.clip.durationMs
    next = { ...shiftFrom(kept, end, grown), clips }
  }
  return withWords({
    ...next, audio: next.audio.map((item) => item.id !== id ? item : {
      ...item, assetId: spoken.assetId, durationMs: Math.min(spoken.durationMs, VIDEO_MAX_MS - line.startMs), trimStartMs: 0, voice: { ...voice, clipId: line.voice?.clipId ?? null },
    }),
    texts: next.texts.map((item) => stretched.has(item.id) ? { ...item, durationMs: Math.max(200, item.durationMs + by) } : item),
  }, [...next.captions.words, ...placed(spoken.words, line.startMs)])
}

/**
 * What was heard in a file (`words` timed from the file's start) as subtitles under the clip, overlay or sound `itemId`
 * that plays it, where it plays and at its speed. The words that stood there before make room.
 */
export function placeTranscript(doc: VideoDoc, itemId: string, words: readonly CaptionWord[]): VideoDoc {
  const place = playedPart(doc, itemId)
  if (!place) return doc
  const { startMs, durationMs, fromMs, speed } = place
  const at = (ms: number) => Math.round(startMs + Math.min(durationMs, Math.max(0, (ms - fromMs) / speed)))
  const heard = words.filter((word) => during(word, fromMs, fromMs + durationMs * speed)).map((word) => ({ ...word, startMs: at(word.startMs), endMs: at(word.endMs) }))
  return withWords({ ...doc, captions: { ...doc.captions, on: true } }, [...doc.captions.words.filter((word) => !during(word, startMs, startMs + durationMs)), ...heard])
}

/** Which part of which file an item plays, and when; null for a picture or colour. */
export function playedPart(doc: VideoDoc, itemId: string): { assetId: string; startMs: number; durationMs: number; fromMs: number; speed: number } | null {
  const sound = doc.audio.find((item) => item.id === itemId)
  if (sound) return { assetId: sound.assetId, startMs: sound.startMs, durationMs: sound.durationMs, fromMs: sound.trimStartMs, speed: 1 }
  const span = clipSpans(doc).find(({ clip }) => clip.id === itemId)
  const item = span ? { media: span.clip.media, startMs: span.startMs, durationMs: span.clip.durationMs } : doc.overlays.find((one) => one.id === itemId)
  if (item?.media.kind !== 'video') return null
  return { assetId: item.media.assetId, startMs: item.startMs, durationMs: item.durationMs, fromMs: item.media.trimStartMs, speed: item.media.speed }
}

/** The subtitle lines as they are shown, for the word editor. */
export const captionLines = (doc: VideoDoc) => captionPages(doc.captions.words, doc.captions.wordsPerView)

/** One line rewritten: the new words share the time of the old ones. An empty line is taken out. */
export function rewriteLine(doc: VideoDoc, words: readonly CaptionWord[], written: string): VideoDoc {
  const old = new Set(words)
  return withWords(doc, [...doc.captions.words.filter((word) => !old.has(word)), ...retimeWords(words, written)])
}

/** The credit lines a caption needs for the files in the video. */
export const creditLines = (doc: VideoDoc): string[] =>
  [...new Set(doc.clips.filter((clip) => clip.credit).map((clip) => [clip.credit, clip.sourceUrl].filter(Boolean).join(' ')))]
