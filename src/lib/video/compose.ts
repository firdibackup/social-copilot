import { CREDIT_Y, emptyDoc, isCreditOf, newAudio, newClip, newCredit, newId, newOverlay, PHOTO_MS, playToEnd, textHeight } from './defaults'
import { VIDEO_MAX_MS, VIDEO_SIZES, type AudioItem, type CaptionWord, type ChromaKey, type Clip, type Effects, type Media, type TextItem, type Tracks, type VideoDoc, type VideoRatio } from './doc'
import { clipSpans, pagesOf, retimeWords, trim } from './engine'
import { follow } from './engine/attach'
import type { VideoMedia } from './options'
import { everyTracks } from './nested'
import { docDurationMs, pictureSpan, sourceMs } from './timeline'

/** What the editor's panels do to a document: a file put in it, a voice line made again, a subtitle rewritten. Pure. */

export interface SpokenPart { assetId: string; durationMs: number; words: CaptionWord[] }
type Added = { doc: VideoDoc; id: string }

/** Half of the longest transition: what a credit can stick out by at an edge. */
const VIDEO_SLIVER_MS = 500

/** A stock film longer than this comes in as its first seconds; its end can be dragged out. */
const FILM_MS = 6000

/** Two pictures at once each keep their own credit readable: the second goes on the next free line. */
const CREDIT_LINES = [0, 1, 2, 3, 4].map((line) => CREDIT_Y - line * 0.022)

/** `texts` with this credit too, on the lowest line that is free while it shows. */
export function onFreeLine(doc: VideoDoc, texts: TextItem[], item: TextItem): TextItem[] {
  const others = texts.filter((other) => other.startMs < item.startMs + item.durationMs && other.startMs + other.durationMs > item.startMs)
  const half = textHeight(item, doc.ratio) / 2
  const y = CREDIT_LINES.find((line) => others.every((other) => Math.abs(other.transform.y - line) >= half + textHeight(other, doc.ratio) / 2)) ?? CREDIT_Y
  return [...texts, { ...item, transform: { ...item.transform, y } }]
}

const withCredit = (doc: VideoDoc, texts: TextItem[], credit: string, startMs: number, durationMs: number): TextItem[] =>
  credit ? onFreeLine(doc, texts, newCredit(credit, startMs, durationMs)) : texts

const mediaOf = (file: VideoMedia, volume: number): Media => file.kind === 'video'
  ? { kind: 'video', assetId: file.id, trimStartMs: 0, speed: 1, volume } : { kind: 'image', assetId: file.id }
const STOCK = new Set(['commons', 'pexels', 'pixabay', 'stock'])
/** The owner's own film goes in whole, as far as the video has room. */
const lengthOf = (file: VideoMedia, room: number) => Math.min(file.kind !== 'video' ? PHOTO_MS : STOCK.has(file.origin) ? Math.min(FILM_MS, file.durationMs) : file.durationMs, room)

/** With the green screen that makes a cut-out film's background see-through, or without one. */
function withKey<T extends { effects?: Effects }>(item: T, key: ChromaKey | null | undefined): T {
  if (!key && !item.effects?.key) return item
  const { key: old, ...rest } = item.effects ?? {}
  const effects = key ? { ...rest, key } : rest
  return { ...item, effects: old && !key && !Object.keys(rest).length ? undefined : effects }
}

/** The clip or layer `id` shows its file without the background: `cut` is made of it. As it was when it has another file by now. */
export const withCutout = (doc: VideoDoc, id: string, cut: VideoMedia): VideoDoc => otherFile(doc, id, cut, true)

/** The clip or layer `id` shows what `cut` was made of again. */
export const withoutCutout = (doc: VideoDoc, id: string, cut: VideoMedia): VideoDoc => otherFile(doc, id, cut, false)

/** Also inside the components, as the one it lies in may be closed by the time the file is there. */
function otherFile<T extends Tracks>(tracks: T, id: string, cut: VideoMedia, without: boolean): T {
  const { from: whole, startMs, key } = cut.cut!
  const [from, to, byMs] = without ? [whole, cut.id, -startMs] : [cut.id, whole, startMs]
  let found = false
  const put = <I extends { id: string; media: Media; effects?: Effects; fit?: Clip['fit'] }>(item: I): I => {
    const { media } = item
    if (media.kind === 'group') {
      const inside = otherFile(media, id, cut, without)
      if (inside === media) return item
      found = true
      return { ...item, media: inside }
    }
    if (item.id !== id || (media.kind !== 'video' && media.kind !== 'image') || media.assetId !== from) return item
    found = true
    // The blurred bands are made of the picture itself: behind a cutout they would look like a background that stayed.
    const fit = item.fit === (without ? 'blur' : 'contain') ? (without ? 'contain' : 'blur') : item.fit
    return withKey({ ...item, ...(fit && { fit }), media: { ...media, assetId: to, ...(media.kind === 'video' && { trimStartMs: Math.max(0, media.trimStartMs + byMs) }) } }, without ? key : null)
  }
  const [clips, overlays] = [tracks.clips.map(put), tracks.overlays.map(put)]
  return found ? { ...tracks, clips, overlays } : tracks
}

/** The owner's own film that lost its end to the limit of the video, `durationMs` of it being left. */
export const cutByLimit = (file: VideoMedia, durationMs: number): boolean => file.kind === 'video' && !STOCK.has(file.origin) && durationMs < file.durationMs

/**
 * Puts a file on the main track behind the clip at `atMs`, or for a `dropped` one at the nearest cut, with its credit
 * on screen. Null when the video is full.
 */
export function insertClip(doc: VideoDoc, file: VideoMedia, atMs: number, dropped = false): Added | null {
  const spans = clipSpans(doc)
  const at = spans.findIndex((span) => atMs < (dropped ? (span.startMs + span.endMs) / 2 : span.endMs))
  const index = at < 0 ? spans.length : dropped ? at : at + 1
  const wide = file.width > 0 && file.width / file.height > 1.2 * (VIDEO_SIZES[doc.ratio].width / VIDEO_SIZES[doc.ratio].height)
  const put = (durationMs: number) => {
    const clip = newClip(mediaOf(file, file.hasAudio ? 1 : 0), durationMs, { ...withKey<{ effects?: Effects }>({}, file.cut?.key), fit: wide && !file.cut ? 'blur' : 'cover', credit: file.credit, sourceUrl: file.sourceUrl })
    const clips = doc.clips.toSpliced(index, 0, clip)
    // The first film goes under a voice or text that was there already; it doesn't push them behind it.
    return { clip, clips, next: spans.length ? follow(doc, { ...doc, clips }) : { ...doc, clips } }
  }
  // What stands behind the clip moves along and has to fit as well, such as a voice that runs past the pictures.
  const timed = (of: VideoDoc) => [...of.overlays, ...of.texts, ...of.audio.filter((item) => item.role !== 'music')]
  const after = new Map(timed(put(200).next).map((item) => [item.id, item.startMs]))
  const behind = timed(doc).filter((item) => after.get(item.id) !== item.startMs).map((item) => item.startMs + item.durationMs)
  const durationMs = lengthOf(file, VIDEO_MAX_MS - Math.max(spans.at(-1)?.endMs ?? 0, ...behind))
  if (durationMs < 200) return null
  const { clip, clips, next } = put(durationMs)
  const picture = pictureSpan(clipSpans({ clips }), index)
  return { doc: { ...next, texts: withCredit(doc, next.texts, file.credit, picture.startMs, picture.endMs - picture.startMs) }, id: clip.id }
}

/** A new video of one file, in the shape closest to the file's own; a sound plays over an empty video. */
export function startWith(file: VideoMedia): VideoDoc {
  if (file.kind === 'audio') return insertMusic(emptyDoc(), { assetId: file.id, durationMs: file.durationMs }).doc
  const off = (ratio: VideoRatio) => Math.abs(Math.log((VIDEO_SIZES[ratio].width / VIDEO_SIZES[ratio].height) / (file.width / file.height || 9 / 16)))
  const [ratio] = (Object.keys(VIDEO_SIZES) as VideoRatio[]).toSorted((a, b) => off(a) - off(b))
  const doc = emptyDoc(ratio)
  return insertClip(doc, file, 0)?.doc ?? doc
}

/** Puts a picture or film above the main track, in its own shape. */
export function insertOverlay(doc: VideoDoc, file: VideoMedia, atMs: number): Added {
  const canvas = VIDEO_SIZES[doc.ratio]
  const startMs = Math.min(Math.round(atMs), VIDEO_MAX_MS - 1000)
  const durationMs = lengthOf(file, VIDEO_MAX_MS - startMs)
  const width = 0.5
  const height = file.width > 0 ? Math.min(0.9, (width * canvas.width * file.height) / file.width / canvas.height) : 0.28
  const item = withKey(newOverlay(mediaOf(file, 0), startMs, durationMs, { width, height }), file.cut?.key)
  return { doc: { ...doc, overlays: [...doc.overlays, item], texts: withCredit(doc, doc.texts, file.credit, startMs, durationMs) }, id: item.id }
}

/**
 * Gives a clip or overlay another file and keeps its place, length and look. The credit on screen goes with the picture:
 * the old one (`shown`) leaves this stretch, also when it ran on over the other half of a cut clip, and the new one takes it.
 */
export function replaceFile(doc: VideoDoc, id: string, file: VideoMedia, shown: string, wasCut = false): VideoDoc {
  // Under the picture's maker stands that of the film behind its frame, which stays.
  const clip = doc.clips.find((one) => one.id === id)
  const credit = clip?.frame?.film ? [file.credit, ...clip.credit.split('\n').slice(1)].filter(Boolean).join('\n') : file.credit
  const put = <T extends { id: string; effects?: Effects }>(item: T): T => item.id !== id ? item : withKey({
    ...item, media: mediaOf(file, 0), ...('credit' in item && { credit, sourceUrl: file.sourceUrl }),
  }, file.cut?.key ?? (wasCut ? null : item.effects?.key))
  const next = { ...doc, clips: doc.clips.map(put), overlays: doc.overlays.map(put) }
  const spans = clipSpans(doc)
  const index = doc.clips.findIndex((clip) => clip.id === id)
  const overlay = doc.overlays.find((item) => item.id === id)
  if (shown === credit || (index < 0 && !overlay)) return next
  const picture = overlay ? { startMs: overlay.startMs, endMs: overlay.startMs + overlay.durationMs } : pictureSpan(spans, index)
  // Also a credit that began with the clip, halfway through the transition into it.
  const from = overlay ? picture.startMs : spans[index].startMs
  const to = picture.endMs
  const texts = doc.texts.flatMap((item) => {
    const end = item.startMs + item.durationMs
    if (!isCreditOf(item.text, shown) || end <= from || item.startMs >= to) return [item]
    // A sliver left over from the edge of a transition isn't a credit for anything.
    return [{ ...item, durationMs: from - item.startMs }, { ...item, id: newId(), startMs: to, durationMs: end - to }].filter((part) => part.durationMs > VIDEO_SLIVER_MS)
  })
  return { ...next, texts: withCredit(doc, texts, credit, picture.startMs, to - picture.startMs) }
}

const LABELLED = /^(?:Ilustrasi|Illustration)(?:, [^.]*)?\.(?= )/

/**
 * A stock photo in a news reel isn't the event itself, and the credit keeps saying so when the owner picks another one: in
 * the words and the language the reel already uses, else with `label`.
 */
export function stockCredit<T extends Pick<VideoMedia, 'origin' | 'credit'>>(doc: VideoDoc, file: T, label: string): T {
  if (!STOCK.has(file.origin) || !file.credit || LABELLED.test(file.credit)) return file
  const used = doc.clips.flatMap((clip) => LABELLED.exec(clip.credit) ?? [])
  // The longest one denies that it is the event.
  const most = used.toSorted((a, b) => b.length - a.length)[0] ?? label
  const photo = most.startsWith('Illustration') ? 'Photo:' : 'Foto:'
  return { ...file, credit: `${most} ${file.credit.replace(/^(?:Foto|Photo):/, photo)}`.slice(0, 300) }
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

/** Background music: from the start, after the song before it, or instead of it. It plays on, again and again, until the video or another song. */
export function insertMusic(doc: VideoDoc, file: { assetId: string; durationMs: number }, atMs?: number): Added {
  const { state, endMs } = musicRoom(doc)
  const swap = atMs === undefined && state === 'full'
  const added = insertAudio(swap ? { ...doc, audio: doc.audio.filter((item) => item.role !== 'music') } : doc, 'music', file, atMs ?? (swap ? 0 : endMs), { fadeInMs: 800, fadeOutMs: 1500 })
  const song = added.doc.audio[added.doc.audio.length - 1]
  const others = added.doc.audio.slice(0, -1)
  const end = docDurationMs(doc)
  if (!doc.clips.length || song.startMs + song.durationMs >= end || others.some((item) => item.role === 'music' && item.startMs + item.durationMs > song.startMs)) return added
  return { doc: { ...doc, audio: [...others, ...playToEnd(song, file.durationMs, end, song.fadeOutMs)] }, id: song.id }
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
  if (!last || !from || !after.clips.length || docDurationMs(from) === endMs || musicRoom(from).state !== 'full') return after
  // Songs chosen before the first clip wait for the rest of the video instead of being cut to that clip.
  if (!from.clips.length && last.startMs + last.durationMs >= endMs) return after
  const kept = songs.filter((item) => item.startMs <= endMs - 200)
  const tail = kept.at(-1)
  if (!tail) return after
  const next = [
    ...kept.slice(0, -1).map((item) => ({ ...item, durationMs: Math.min(item.durationMs, endMs - item.startMs) })),
    ...playToEnd(tail, lengthOf(tail.assetId) ?? 0, endMs, last.fadeOutMs),
  ]
  return { ...after, audio: [...after.audio.filter((item) => item.role !== 'music'), ...next] }
}

/** A sentence nobody timed, such as one the owner recorded: its words share the length. */
export const evenWords = (text: string, durationMs: number): CaptionWord[] => retimeWords([{ text: '-', startMs: 0, endMs: durationMs }], text)

const withWords = (doc: VideoDoc, words: CaptionWord[]): VideoDoc => ({ ...doc, captions: { ...doc.captions, words: words.toSorted((a, b) => a.startMs - b.startMs) } })
const during = (word: CaptionWord, startMs: number, endMs: number) => (word.startMs + word.endMs) / 2 >= startMs && (word.startMs + word.endMs) / 2 < endMs
const placed = (words: readonly CaptionWord[], atMs: number) => words.map((word) => ({ ...word, startMs: word.startMs + atMs, endMs: word.endMs + atMs }))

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
    const longer = by ? trim(doc, clipId, 'end', by, sourceMs(media, (one) => lengths[one])) : doc
    base = { ...longer, clips: longer.clips.map((clip) => clip.id === clipId ? { ...clip, line: undefined } : clip) }
  }
  const { doc: next, id } = insertAudio(base, 'voice', spoken, span ? span.startMs : atMs, { voice })
  const { startMs } = next.audio[next.audio.length - 1]
  // Two voices at once would mix their words in the subtitles: the new line is the one to read.
  const others = next.captions.words.filter((word) => !spoken.words.length || !during(word, startMs, startMs + spoken.durationMs))
  return { doc: withWords(next, [...others, ...placed(spoken.words, startMs)]), id }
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
  const media = under?.clip.media
  // A shorter line is put in first: the clip cannot be cut below what is still said over it.
  const spokenNow = by < 0 ? { ...kept, audio: kept.audio.map((item) => item.id === id ? { ...item, durationMs: spoken.durationMs } : item) } : kept
  const next = under && by ? trim(spokenNow, under.clip.id, 'end', by, media && sourceMs(media, (one) => lengths[one])) : kept
  return withWords({
    ...next, audio: next.audio.map((item) => item.id !== id ? item : {
      ...item, assetId: spoken.assetId, durationMs: Math.min(spoken.durationMs, VIDEO_MAX_MS - line.startMs), trimStartMs: 0, voice: { ...voice, clipId: line.voice?.clipId ?? null },
    }),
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
export const captionLines = (doc: VideoDoc) => pagesOf(doc.captions)

/** One line rewritten: the new words share the time of the old ones. An empty line is taken out. */
export function rewriteLine(doc: VideoDoc, words: readonly CaptionWord[], written: string): VideoDoc {
  const old = new Set(words)
  return withWords(doc, [...doc.captions.words.filter((word) => !old.has(word)), ...retimeWords(words, written)])
}

/** The credit lines a caption needs for the files in the video, those over the clips too. A film behind a frame is listed by its own clip. */
export const creditLines = (doc: VideoDoc, files: Readonly<Record<string, Pick<VideoMedia, 'credit' | 'sourceUrl'> | undefined>> = {}): string[] =>
  [...new Set(everyTracks(doc).flatMap(({ clips, overlays }) => [...clips, ...overlays.flatMap(({ media }) => ('assetId' in media && files[media.assetId]) || [])]).filter((clip) => clip.credit).map((clip) => [clip.credit.split('\n')[0], clip.sourceUrl].filter(Boolean).join(' ')))]
