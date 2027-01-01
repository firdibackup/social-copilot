import { describe, expect, it } from 'vitest'
import type { AudioItem, VideoDoc } from '../doc'
import { clipSpans } from '../timeline'
import { copyItems, pasteIndex, pasteItems, type Copied } from './clipboard'
import { clip, doc, text } from './test-doc'

const voice = (id: string, startMs: number, clipId: string | null = null): AudioItem => ({
  id, role: 'voice', assetId: 'v', startMs, durationMs: 1000, trimStartMs: 0, volume: 1, fadeInMs: 0, fadeOutMs: 0, duck: false,
  voice: { name: 'id-ID-GadisNeural', text: id, ratePct: 0, clipId },
})
const word = (textOf: string, startMs: number) => ({ text: textOf, startMs, endMs: startMs + 200 })
/** Three clips of two seconds; the second has a voice, a text and a word of its own. */
const project = (): VideoDoc => doc({
  clips: [clip('c1'), clip('c2'), clip('c3')],
  texts: [text('t2', { startMs: 2500, durationMs: 1000 })],
  audio: [voice('a2', 2200, 'c2')],
  captions: { ...doc().captions, on: true, words: [word('satu', 100), word('dua', 2400)] },
})
let n = 0
const newId = () => `n${++n}`
const put = (to: VideoDoc, copied: Copied | null, atMs: number, depth?: number) => {
  const made = pasteItems(to, copied!, atMs, newId, depth)
  if (typeof made === 'string') throw new Error(made)
  return made
}

describe('copyItems', () => {
  it('takes what belongs to the chosen clip along, and only the words said in it', () => {
    const copied = copyItems(project(), ['c2'])!
    expect(copied.clips.map((one) => one.id)).toEqual(['c2'])
    expect([copied.texts.length, copied.audio.length, copied.words.map((one) => one.text)]).toEqual([1, 1, ['dua']])
    expect(copied.homes).toEqual({ t2: 'c2', a2: 'c2' })
  })
  it('copies a text alone without its clip, and nothing for the subtitles', () => {
    expect(copyItems(project(), ['t2'])).toMatchObject({ clips: [], homes: {}, texts: [{ id: 't2' }] })
    expect(copyItems(project(), ['captions'])).toBeNull()
  })
})

describe('pasteItems', () => {
  it('puts a clip at the cut by the playhead, else behind the clip it is on', () => {
    expect([0, 60, 1000, 1990, 9000].map((ms) => pasteIndex(project(), ms))).toEqual([0, 0, 1, 1, 3])
  })
  it('puts a clip in with its voice, text and words, and moves what comes behind it', () => {
    const now = project()
    const made = put(now, copyItems(now, ['c2']), 4000)
    expect(made.doc.clips).toHaveLength(4)
    expect(made.doc.clips[2].id).toBe(made.ids[0])
    expect(made.atMs).toBe(4000)
    expect(made.doc.texts.map((one) => one.startMs)).toEqual([2500, 4500])
    expect(made.doc.audio.map((one) => [one.startMs, one.voice?.clipId])).toEqual([[2200, 'c2'], [4200, made.ids[0]]])
    expect(made.doc.captions.words.map((one) => one.startMs)).toEqual([100, 2400, 4400])
    expect(new Set([...made.doc.clips, ...made.doc.texts, ...made.doc.audio].map((one) => one.id)).size).toBe(8)
    expect(now).toEqual(project())
  })
  it('moves what stands behind the place it is put', () => {
    const now = project()
    const made = put(now, copyItems(now, ['c1']), 0)
    expect(clipSpans(made.doc).map((span) => span.startMs)).toEqual([0, 2000, 4000, 6000])
    expect(made.doc.texts[0].startMs).toBe(4500)
  })
  it('puts loose items at the playhead with the distance they had, also in an empty video', () => {
    const copied = copyItems(doc({ texts: [text('x', { startMs: 1000 }), text('y', { startMs: 1700 })] }), ['x', 'y'])
    const made = put(doc(), copied, 5000)
    expect(made.doc.texts.map((one) => one.startMs)).toEqual([5000, 5700])
    expect(made.ids).toEqual(made.doc.texts.map((one) => one.id))
  })
  it('says when there is no room left', () => {
    const long = doc({ clips: [clip('a', { durationMs: 170_000 }), clip('b', { durationMs: 20_000 })] })
    expect(pasteItems(doc({ clips: [long.clips[0]] }), copyItems(long, ['b'])!, 0, newId)).toBe('full')
    expect(pasteItems(doc(), copyItems(project(), ['t2'])!, 180_000, newId)).toBe('full')
  })
})
