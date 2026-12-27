import { describe, expect, it } from 'vitest'
import { followMusic, insertClip } from '../compose'
import { newAudio, newCredit, newText } from '../defaults'
import type { VideoDoc } from '../doc'
import { startHistory, step, undo } from '../history'
import type { VideoMedia } from '../options'
import { clipSpans, docDurationMs, pictureSpan } from '../timeline'
import { duplicateMany, keepStarts, removeMany, splitAt } from './arrange'
import { duplicate, reorderClip, setSpeed, trim } from './edit'
import { clip, doc } from './test-doc'

// Three clips of 2 s, each with its title, one title over all of them, a credit and a narration line with its words on
// the second, and music to the end.
const title = (name: string, startMs: number, durationMs: number) => ({ ...newText(name, startMs, durationMs), id: name })
const line = (id: string, clipId: string, startMs: number, durationMs: number) => ({
  ...newAudio('voice', `voice-${id}`, startMs, durationMs, { voice: { name: 'v', text: id, ratePct: 0, clipId } }), id,
})
const word = (text: string, startMs: number) => ({ text, startMs, endMs: startMs + 300 })

function film(): VideoDoc {
  const clips = [clip('a'), clip('b', { credit: 'Foto: B / CC0' }), clip('c')]
  const base = doc({
    clips,
    texts: [title('A', 0, 2000), title('B', 2000, 2000), title('C', 4000, 2000), title('semua', 0, 6000), { ...newCredit('Foto: B / CC0', 2000, 2000), id: 'kredit' }],
    audio: [line('suaraB', 'b', 2000, 1800), { ...newAudio('music', 'lagu', 0, 6000), id: 'musik' }],
  })
  return { ...base, captions: { ...base.captions, on: true, words: [word('a', 200), word('b1', 2200), word('b2', 3200), word('c', 4200)] } }
}

const starts = (value: VideoDoc) => value.clips.map((item, i) => [item.id, clipSpans(value)[i].startMs])
const texts = (value: VideoDoc) => value.texts.map((item) => [item.text, item.startMs, item.durationMs]).sort((a, b) => Number(a[1]) - Number(b[1]) || String(a[0]).localeCompare(String(b[0])))
const voices = (value: VideoDoc) => value.audio.filter((item) => item.role === 'voice').map((item) => [item.voice?.clipId, item.startMs, item.durationMs])
const words = (value: VideoDoc) => value.captions.words.map((item) => [item.text, item.startMs])
const music = (value: VideoDoc) => value.audio.filter((item) => item.role === 'music').map((item) => [item.startMs, item.durationMs])
/** As the editor does it: the change, then music that reached the end follows the new length. */
const edited = (before: VideoDoc, after: VideoDoc) => followMusic([before], after, () => 60_000)
let made = 0
const newId = () => `baru${++made}`

describe('what goes with a clip', () => {
  it('is removed with it, what runs over several clips stays, and the music gets shorter', () => {
    const before = film()
    const after = edited(before, removeMany(before, ['b']).doc)
    expect(starts(after)).toEqual([['a', 0], ['c', 2000]])
    expect(texts(after)).toEqual([['A', 0, 2000], ['semua', 0, 4000], ['C', 2000, 2000]])
    expect(voices(after)).toEqual([])
    expect(words(after)).toEqual([['a', 200], ['c', 2200]])
    expect(music(after)).toEqual([[0, 4000]])
    expect(docDurationMs(after)).toBe(4000)
  })

  it('moves with it to another place in the order', () => {
    const before = film()
    const after = edited(before, reorderClip(before, 'b', 0))
    expect(starts(after)).toEqual([['b', 0], ['a', 2000], ['c', 4000]])
    expect(texts(after)).toEqual([['B', 0, 2000], ['Foto: B / CC0', 0, 2000], ['semua', 0, 6000], ['A', 2000, 2000], ['C', 4000, 2000]])
    expect(voices(after)).toEqual([['b', 0, 1800]])
    expect(words(after)).toEqual([['b1', 200], ['b2', 1200], ['a', 2200], ['c', 4200]])
    expect(music(after)).toEqual([[0, 6000]])
  })

  it('is copied with it, also when the copy is made of a clip and its title together', () => {
    const before = film()
    const after = duplicateMany(before, ['b', 'B'], newId).doc
    const copy = after.clips[2].id
    expect(clipSpans(after).map((span) => span.startMs)).toEqual([0, 2000, 4000, 6000])
    expect(texts(after)).toEqual([['A', 0, 2000], ['semua', 0, 8000], ['B', 2000, 2000], ['Foto: B / CC0', 2000, 2000], ['B', 4000, 2000], ['Foto: B / CC0', 4000, 2000], ['C', 6000, 2000]])
    expect(voices(after)).toEqual([['b', 2000, 1800], [copy, 4000, 1800]])
    expect(words(after)).toEqual([['a', 200], ['b1', 2200], ['b2', 3200], ['b1', 4200], ['b2', 5200], ['c', 6200]])
    expect(new Set(after.texts.map((item) => item.id)).size).toBe(after.texts.length)
    expect(music(edited(before, duplicate(before, 'b', 'x')))).toEqual([[0, 8000]])
  })

  it('stays where it is when a clip is split, the credit on both parts', () => {
    const before = film()
    const after = splitAt(before, ['b'], 3000, newId).doc
    expect(after.clips.map((item) => item.durationMs)).toEqual([2000, 1000, 1000, 2000])
    expect(texts(after)).toEqual([['A', 0, 2000], ['semua', 0, 6000], ['B', 2000, 2000], ['Foto: B / CC0', 2000, 1000], ['Foto: B / CC0', 3000, 1000], ['C', 4000, 2000]])
    expect(voices(after)).toEqual([['b', 2000, 1800]])
    expect(words(after)).toEqual(words(before))
  })

  it('follows a trimmed end', () => {
    const before = film()
    const after = edited(before, trim(before, 'b', 'end', -500))
    expect(texts(after)).toEqual([['A', 0, 2000], ['semua', 0, 5500], ['B', 2000, 1500], ['Foto: B / CC0', 2000, 1500], ['C', 3500, 2000]])
    expect(voices(after)).toEqual([['b', 2000, 1800]])
    expect(music(after)).toEqual([[0, 5500]])
  })

  it('loses the words of footage cut off the front', () => {
    const base = film()
    const before = { ...base, clips: base.clips.with(1, clip('b', { media: { kind: 'video', assetId: 'film', trimStartMs: 0, speed: 1, volume: 1 } })), audio: base.audio.filter((item) => item.role === 'music') }
    const after = trim(before, 'b', 'start', 500, 5000)
    expect(words(after)).toEqual([['a', 200], ['b2', 2700], ['c', 3700]])
  })

  it('gets longer and shorter with the speed of a film', () => {
    const base = film()
    const before = { ...base, clips: base.clips.with(1, clip('b', { media: { kind: 'video', assetId: 'film', trimStartMs: 0, speed: 1, volume: 1 } })) }
    const after = setSpeed(before, 'b', 2)
    expect(clipSpans(after).map((span) => span.startMs)).toEqual([0, 2000, 3000])
    expect(after.texts.find((item) => item.text === 'B')).toMatchObject({ startMs: 2000, durationMs: 1000 })
  })

  it('speeds a film up only as far as its narration leaves room for', () => {
    const base = film()
    const movie = { kind: 'video' as const, assetId: 'film', trimStartMs: 0, speed: 1, volume: 1 }
    const before = { ...base, clips: base.clips.with(1, clip('b', { media: movie })), audio: [line('dua', 'b', 2000, 1600), line('tiga', 'c', 4000, 1700)] }
    const after = setSpeed(before, 'b', 4)
    expect(after.clips[1].media).toMatchObject({ speed: 1.25 })
    expect(voices(after)).toEqual([['b', 2000, 1600], ['c', 3600, 1700]])
    // Not even by a few hundredths of a second.
    expect(setSpeed(before, 'b', 1.3).clips[1].media).toMatchObject({ speed: 1.25 })
    // A line that fills its clip leaves no room at all; slower is always fine.
    const full = { ...before, audio: [line('dua', 'b', 2000, 2000), line('tiga', 'c', 4000, 1700)] }
    expect(setSpeed(full, 'b', 2)).toBe(full)
    expect(setSpeed(full, 'b', 0.5).clips[1].durationMs).toBe(4000)
    // Without narration the speed is the owner's.
    expect(setSpeed({ ...before, audio: [] }, 'b', 4).clips[1].durationMs).toBe(500)
  })

  it('changes its credit halfway through a transition', () => {
    const before = film()
    const faded = { ...before, clips: before.clips.map((item, i) => i ? { ...item, transition: { kind: 'fade' as const, durationMs: 400 } } : item) }
    const after = keepStarts(before, faded, () => undefined)
    expect(clipSpans(after).map((span) => span.startMs)).toEqual([0, 2000, 4000])
    const picture = pictureSpan(clipSpans(after), 1)
    expect([picture.startMs, picture.endMs]).toEqual([2200, 4200])
    expect(after.texts.find((item) => item.id === 'kredit')).toMatchObject({ startMs: 2200, durationMs: 2000 })
    expect(after.texts.find((item) => item.id === 'B')).toMatchObject({ startMs: 2000, durationMs: 2000 })
  })

  it('holds the picture before a line that would otherwise be talked over', () => {
    const base = film()
    const before = { ...base, audio: [line('satu', 'a', 0, 2500), line('tiga', 'c', 4000, 2000)] }
    const after = removeMany(before, ['b']).doc
    expect(after.clips.map((item) => item.durationMs)).toEqual([2500, 2000])
    expect(voices(after)).toEqual([['a', 0, 2500], ['c', 2500, 2000]])
  })

  it('cannot be trimmed shorter than the narration that another line follows, or that ends the video', () => {
    const base = film()
    const before = { ...base, audio: [line('dua', 'b', 2000, 1800), line('tiga', 'c', 4000, 1700)] }
    expect(trim(before, 'b', 'end', -1000).clips[1].durationMs).toBe(1800)
    expect(trim(before, 'b', 'start', 1000).clips[1].durationMs).toBe(1800)
    expect(trim(before, 'c', 'end', -1000).clips[2].durationMs).toBe(1700)
    const film1 = { ...before, clips: before.clips.with(1, clip('b', { media: { kind: 'video', assetId: 'film', trimStartMs: 0, speed: 1, volume: 1 } })) }
    expect(voices(trim(film1, 'b', 'end', -1000, 5000))).toEqual([['b', 2000, 1800], ['c', 3800, 1700]])
    // Lines that already overlapped are the owner's own mix and don't hold the edge.
    const mixed = { ...base, audio: [line('dua', 'b', 2000, 3000), line('tiga', 'c', 4000, 1700)] }
    expect(trim(mixed, 'b', 'end', -1000).clips[1].durationMs).toBe(1000)
  })

  it('is not deleted unseen when it runs over several clips that all go', () => {
    const base = film()
    const before = { ...base, texts: [...base.texts, title('dua', 0, 4000)] }
    const after = removeMany(before, ['a', 'b']).doc
    expect(after.texts.map((item) => item.id)).toContain('dua')
    expect(docDurationMs(after)).toBe(2000)
  })

  it('leaves what stands after the last clip that far behind it', () => {
    const base = film()
    const before = { ...base, texts: [title('akhir', 6500, 1000)] }
    expect(removeMany(before, ['b']).doc.texts[0].startMs).toBe(4500)
  })

  it('moves along when a clip comes in between', () => {
    const before = film()
    const file: VideoMedia = { id: 'foto', kind: 'image', status: 'ready', origin: 'upload', title: '', url: 'x', posterUrl: null, durationMs: 0, width: 1080, height: 1920, hasAudio: false, waveform: [], credit: '', sourceUrl: '', error: null }
    const after = insertClip(before, file, 1000)!.doc
    const length = after.clips[1].durationMs
    expect(after.texts.find((item) => item.id === 'B')).toMatchObject({ startMs: 2000 + length, durationMs: 2000 })
    expect(voices(after)).toEqual([['b', 2000 + length, 1800]])
  })

  it('comes back with one undo', () => {
    const before = film()
    const history = step(startHistory(before), edited(before, removeMany(before, ['b']).doc))
    expect(undo(history).present).toBe(before)
  })
})
