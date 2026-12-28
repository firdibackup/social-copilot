import { describe, expect, it } from 'vitest'
import { newAudio, newClip, newText, emptyDoc } from '@/lib/video/defaults'
import type { Clip, VideoDoc } from '@/lib/video/doc'
import { scenes, textsOf } from './scenes'

const clip = (id: string, extra: Partial<Clip> = {}): Clip => ({ ...newClip({ kind: 'color', color: '#000000' }), id, durationMs: 3000, transition: { kind: 'none', durationMs: 0 }, ...extra })
const voice = (id: string, clipId: string | null, startMs: number, durationMs: number): VideoDoc['audio'][number] => ({
  ...newAudio('voice', 'file', startMs, durationMs), id, voice: { name: 'id-ID-GadisNeural', text: id, ratePct: 0, clipId },
})
const read = (doc: VideoDoc) => scenes(doc).map(({ clipId, line, startMs, endMs }) => [clipId, line, startMs, endMs])

describe('scenes', () => {
  it('keeps the clips of one long sentence together', () => {
    expect(read({ ...emptyDoc(), clips: [clip('a'), clip('b'), clip('c')], audio: [voice('one', 'a', 0, 5000), voice('two', 'c', 6000, 2000)] }))
      .toEqual([['a', 'one', 0, 6000], ['c', 'two', 6000, 9000]])
  })
  it('makes a silent clip a scene of its own', () => {
    expect(read({ ...emptyDoc(), clips: [clip('a'), clip('b')], audio: [voice('one', 'a', 0, 3400)] })).toEqual([['a', 'one', 0, 3000], ['b', null, 3000, 6000]])
  })
  it('opens a scene for a sentence that waits for its voice', () => {
    expect(read({ ...emptyDoc(), clips: [clip('a'), clip('b', { line: 'Menunggu' })], audio: [voice('one', 'a', 0, 5000)] })).toEqual([['a', 'one', 0, 3000], ['b', 'b', 3000, 6000]])
  })
  it('gives a voice without a clip its own row', () => {
    expect(read({ ...emptyDoc(), clips: [clip('a')], audio: [voice('one', 'a', 0, 1000), voice('two', 'a', 1500, 1000), voice('three', null, 4000, 1000)] }))
      .toEqual([['a', 'one', 0, 3000], [null, 'two', 1500, 2500], [null, 'three', 4000, 5000]])
  })
})

describe('textsOf', () => {
  it('gives a title to the scene that comes in with it, not to the one still going out', () => {
    // The first clip runs 300 ms into the second, which is when the second scene's title appears.
    const doc: VideoDoc = {
      ...emptyDoc(), clips: [clip('a'), clip('b', { transition: { kind: 'fade', durationMs: 300 } })],
      texts: [newText('kecil', 0, 2700, { style: { ...newText('', 0).style, size: 0.05 } }), newText('Judul satu', 0, 2700), newText('Judul dua', 2700, 3000)],
    }
    const rows = scenes(doc)
    expect(rows[0].endMs).toBeGreaterThan(rows[1].startMs)
    expect(rows.map((row) => textsOf(doc, rows, row).map((item) => item.text))).toEqual([['Judul satu'], ['Judul dua']])
  })
  it('gives all the lines of a card, without an arrow that says nothing on its own', () => {
    const line = (text: string, startMs: number) => newText(text, startMs, 6000 - startMs, { card: true })
    const doc: VideoDoc = { ...emptyDoc(), clips: [clip('a'), clip('b')], texts: [newText('Judul', 0, 2700), line('Harga solar', 3000), line('Rp16.750', 3400), line('↑', 3500), line('dari Rp6.800', 4200)] }
    const rows = scenes(doc)
    expect(rows.map((row) => textsOf(doc, rows, row).map((item) => item.text))).toEqual([['Judul'], ['Harga solar', 'Rp16.750', 'dari Rp6.800']])
  })
})
