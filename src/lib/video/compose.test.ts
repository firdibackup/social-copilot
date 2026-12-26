import { describe, expect, it } from 'vitest'
import { creditLines, insertClip, insertOverlay, insertVoice, replaceVoice, rewriteLine, captionLines } from './compose'
import { emptyDoc, newAudio, newClip, newText } from './defaults'
import { redo, startHistory, step, undo } from './history'
import type { VideoMedia } from './options'
import { CAPTION_PRESETS, TEXT_PRESETS, TRANSITION_PACKS } from './presets'
import { clipSpans } from './timeline'
import { parseVideoDoc } from './validate'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const file = (values: Partial<VideoMedia> = {}): VideoMedia => ({
  id: id(1), kind: 'image', status: 'ready', origin: 'upload', title: '', url: 'x', posterUrl: null, durationMs: 0, width: 1080, height: 1920,
  hasAudio: false, waveform: [], credit: '', sourceUrl: '', error: null, ...values,
})
const words = (text: string, from = 0) => text.split(' ').map((word, i) => ({ text: word, startMs: from + i * 400, endMs: from + i * 400 + 350 }))

describe('adding files', () => {
  it('puts a clip behind the one under the playhead and moves what follows', () => {
    const start = { ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 2000), newClip({ kind: 'color', color: '#222222' }, 2000)], texts: [newText('nanti', 2500, 1000)] }
    const added = insertClip(start, file({ credit: 'Foto: A / CC BY 4.0', sourceUrl: 'https://x.test/a' }), 500)!
    expect(added.doc.clips.map((clip) => clip.durationMs)).toEqual([2000, 3000, 2000])
    expect(added.doc.clips[1].id).toBe(added.id)
    expect(added.doc.texts.map((item) => [item.text, item.startMs])).toEqual([['nanti', 5500], ['Foto: A / CC BY 4.0', 2000]])
    expect(creditLines(added.doc)).toEqual(['Foto: A / CC BY 4.0 https://x.test/a'])
    expect(parseVideoDoc(added.doc)).toEqual(added.doc)
  })

  it('refuses a clip when the video is full, and keeps an overlay in its own shape', () => {
    expect(insertClip({ ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 90_000)] }, file(), 0)).toBeNull()
    const { doc } = insertOverlay(emptyDoc(), file({ width: 1000, height: 1000 }), 200)
    expect(doc.overlays[0].height).toBeCloseTo((0.5 * 1080) / 1920)
  })
})

describe('voice lines', () => {
  const clips = [newClip({ kind: 'color', color: '#111111' }, 2250), newClip({ kind: 'color', color: '#222222' }, 3000)]
  const base = {
    ...emptyDoc(), clips,
    audio: [
      newAudio('voice', id(2), 0, 2000, { voice: { name: 'v', text: 'satu dua tiga', ratePct: 0, clipId: clips[0].id } }),
      newAudio('voice', id(3), 2250, 2000, { voice: { name: 'v', text: 'empat lima', ratePct: 0, clipId: clips[1].id } }),
    ],
    texts: [newText('awal', 0, 2250), newText('akhir', 2250, 3000)],
  }
  const doc = { ...base, captions: { ...base.captions, words: [...words('satu dua tiga'), ...words('empat lima', 2250)] } }

  it.each([[3000, 1000], [1200, -800]])('a line of %i ms moves the scenes after it by %i ms', (durationMs, by) => {
    const next = replaceVoice(doc, doc.audio[0].id, { assetId: id(9), durationMs, words: words('baru') }, { text: 'baru', name: 'v2', ratePct: 5 })
    expect(clipSpans(next).map((span) => span.startMs)).toEqual([0, 2250 + by])
    expect(next.audio.map((item) => [item.assetId, item.startMs, item.durationMs])).toEqual([[id(9), 0, durationMs], [id(3), 2250 + by, 2000]])
    expect(next.audio[0].voice).toEqual({ text: 'baru', name: 'v2', ratePct: 5, clipId: clips[0].id })
    expect(next.captions.words.map((word) => [word.text, word.startMs])).toEqual([['baru', 0], ['empat', 2250 + by], ['lima', 2650 + by]])
    expect(next.texts.map((item) => [item.startMs, item.durationMs])).toEqual([[0, 2250 + by], [2250 + by, 3000]])
  })

  it('gives a waiting scene its voice: the clip grows with it and the sentence goes', () => {
    const waiting = { ...base, audio: [base.audio[1]], clips: [{ ...clips[0], line: 'satu dua tiga' }, clips[1]] }
    const { doc: next } = insertVoice(waiting, { assetId: id(9), durationMs: 3000, words: words('satu dua') }, { name: 'v', text: 'satu dua', ratePct: 0, clipId: clips[0].id }, 5000)
    expect(next.clips.map((clip) => [clip.durationMs, clip.line])).toEqual([[3000, undefined], [3000, undefined]])
    expect(next.audio.map((item) => [item.assetId, item.startMs])).toEqual([[id(3), 3000], [id(9), 0]])
    expect(next.captions.words[0].startMs).toBe(0)
  })

  it('adds a line at the playhead and rewrites a subtitle', () => {
    const { doc: next } = insertVoice(emptyDoc(), { assetId: id(4), durationMs: 900, words: words('halo semua') }, { name: 'v', text: 'halo semua', ratePct: 0, clipId: null }, 1000)
    expect(captionLines(next)[0].words.map((word) => word.startMs)).toEqual([1000, 1400])
    const edited = rewriteLine(next, captionLines(next)[0].words, 'halo kawan semua')
    expect(edited.captions.words.map((word) => word.text)).toEqual(['halo', 'kawan', 'semua'])
    expect(rewriteLine(next, captionLines(next)[0].words, '  ').captions.words).toEqual([])
  })
})

it('undoes one drag as one step and forgets the redo after a new change', () => {
  let history = startHistory(0)
  for (const value of [1, 2, 3]) history = step(history, value, 'drag')
  history = step(history, 4)
  expect(undo(undo(history)).present).toBe(0)
  expect(redo(undo(history)).present).toBe(4)
  expect(step(undo(history), 9).future).toEqual([])
  // A drag after an undo is a step of its own.
  expect(undo(step(undo(history), 8, 'drag')).present).toBe(3)
})

it('ready-made looks pass the check of the server', () => {
  const doc = { ...emptyDoc(), texts: TEXT_PRESETS.map((preset) => newText(preset.sample, 0, 2000, { width: preset.width, style: preset.style, enter: preset.enter, exit: preset.exit })),
    clips: TRANSITION_PACKS.flatMap((pack) => pack.steps.map((transition) => newClip({ kind: 'color', color: '#111111' }, 2000, { transition }))) }
  expect(parseVideoDoc(doc)).toEqual(doc)
  for (const { look } of CAPTION_PRESETS) expect(parseVideoDoc({ ...doc, captions: { ...doc.captions, ...look } }).captions).toEqual({ ...doc.captions, ...look })
})
