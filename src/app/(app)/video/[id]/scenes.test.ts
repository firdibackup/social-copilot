import { describe, expect, it } from 'vitest'
import { newAudio, newClip, newCredit, newText, emptyDoc } from '@/lib/video/defaults'
import type { Clip, VideoDoc } from '@/lib/video/doc'
import { coverAt, scenes } from './scenes'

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

describe('coverAt', () => {
  const doc: VideoDoc = { ...emptyDoc(), clips: [clip('a', { credit: 'Foto: Sari' })] }
  it('shows the first headline, not the credit', () => {
    expect(coverAt({ ...doc, texts: [newText('Kedua', 4000, 2000), newCredit('Foto: Sari', 0, 3000), newText('Pertama', 200, 3000)] })).toBeCloseTo(1200, -2)
  })
  it('stays at the start without a headline', () => {
    expect(coverAt({ ...doc, texts: [newCredit('Foto: Sari', 0, 3000)] })).toBe(0)
  })
})
