import { describe, expect, it } from 'vitest'
import { newAudio, newText } from '../defaults'
import type { VideoDoc } from '../doc'
import { clipSpans, docDurationMs } from '../timeline'
import { parseVideoDoc } from '../validate'
import { cutOut, tidyRanges } from './cut'
import { clip, doc } from './test-doc'

let made = 0
const newId = () => `baru${++made}`
const film = (id: string, more = {}) => clip(id, { media: { kind: 'video', assetId: '00000000-0000-4000-8000-000000000001', trimStartMs: 1000, speed: 2, volume: 1 }, ...more })
const word = (text: string, startMs: number) => ({ text, startMs, endMs: startMs + 300 })

function reel(clips = [film('a'), film('b'), film('c')]): VideoDoc {
  const base = doc({
    clips,
    texts: [{ ...newText('semua', 0, 6000), id: 'semua' }, { ...newText('dalam', 2600, 200), id: 'dalam' }, { ...newText('akhir', 5000, 1000), id: 'akhir' }],
    audio: [
      { ...newAudio('voice', '00000000-0000-4000-8000-000000000002', 2000, 2000), id: 'suara', trimStartMs: 100 },
      { ...newAudio('music', '00000000-0000-4000-8000-000000000003', 0, 6000), id: 'musik' },
    ],
    markers: [1000, 2700, 5000],
  })
  return { ...base, captions: { ...base.captions, on: true, words: [word('satu', 2000), word('eh', 2600), word('dua', 3200), word('tiga', 5000)] } }
}

describe('taking time out of a video', () => {
  it('closes every track over the cut', () => {
    const after = cutOut(reel(), [{ fromMs: 2500, toMs: 3000 }], newId)
    expect(docDurationMs(after)).toBe(5500)
    expect(clipSpans(after).map((span) => [span.startMs, span.endMs])).toEqual([[0, 2000], [2000, 2500], [2500, 3500], [3500, 5500]])
    // Twice as fast: a second into the clip is two seconds into the film.
    expect(after.clips.map((one) => one.media.kind === 'video' && one.media.trimStartMs)).toEqual([1000, 1000, 3000, 1000])
    expect(after.texts.map((one) => [one.id, one.startMs, one.durationMs])).toEqual([['semua', 0, 5500], ['akhir', 4500, 1000]])
    const voices = after.audio.filter((one) => one.role === 'voice')
    expect(voices.map((one) => [one.startMs, one.durationMs, one.trimStartMs])).toEqual([[2000, 500, 100], [2500, 1000, 1100]])
    expect(after.audio.find((one) => one.role === 'music')?.durationMs).toBe(5500)
    expect(after.captions.words.map((one) => [one.text, one.startMs])).toEqual([['satu', 2000], ['dua', 2700], ['tiga', 4500]])
    expect(after.markers).toEqual([1000, 2500, 4500])
    expect(new Set([...after.clips, ...after.audio].map((one) => one.id)).size).toBe(7)
  })

  it('keeps the rest in place when the cut runs through a transition', () => {
    const fade = { kind: 'fade' as const, durationMs: 400 }
    const before = reel([film('a'), film('b', { transition: fade }), film('c', { transition: fade })])
    const total = docDurationMs(before)
    const after = cutOut(before, [{ fromMs: 1500, toMs: 1800 }], newId)
    expect(clipSpans(after).at(-1)!.endMs).toBe(clipSpans(before).at(-1)!.endMs - 300)
    expect(docDurationMs(after)).toBe(total - 300)
    expect(clipSpans(after).at(-1)!.transitionMs).toBe(400)
  })

  it('leaves no sliver behind and still ends in the right place', () => {
    const after = cutOut(reel(), [{ fromMs: 2050, toMs: 3950 }], newId)
    expect(after.clips.every((one) => one.durationMs >= 100)).toBe(true)
    expect(clipSpans(after).at(-1)!.endMs).toBe(4100)
  })

  it('takes several ranges, whatever their order, and what is left can be saved', () => {
    expect(tidyRanges([{ fromMs: 500, toMs: 900 }, { fromMs: 100, toMs: 300 }, { fromMs: 250, toMs: 500 }, { fromMs: 9, toMs: 9 }])).toEqual([{ fromMs: 100, toMs: 900 }])
    const after = cutOut(reel(), [{ fromMs: 4500, toMs: 4700 }, { fromMs: 100, toMs: 400 }, { fromMs: 2590, toMs: 2910 }], newId)
    expect(docDurationMs(after)).toBe(6000 - 820)
    const clean = JSON.parse(JSON.stringify(after))
    expect(() => parseVideoDoc(clean)).not.toThrow()
  })
})
