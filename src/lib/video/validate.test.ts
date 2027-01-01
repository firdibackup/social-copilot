import { describe, expect, it } from 'vitest'
import { emptyDoc, newAudio, newClip, newOverlay, newText } from './defaults'
import { VIDEO_MAX_MS, type VideoDoc } from './doc'
import { clipSpans, docAssetIds, docDurationMs } from './timeline'
import { InvalidVideoDoc, parseVideoDoc } from './validate'

const ID = '0f72cb58-dd04-4e85-bb7a-850895de20cd'
const doc = (extra: Partial<VideoDoc> = {}): VideoDoc => ({ ...emptyDoc(), ...extra })
const through = (value: unknown) => parseVideoDoc(JSON.parse(JSON.stringify(value)))

describe('parseVideoDoc', () => {
  it('keeps a complete document exactly as it was', () => {
    const full = doc({
      clips: [newClip({ kind: 'image', assetId: ID }), newClip({ kind: 'video', assetId: ID, trimStartMs: 500, speed: 1.5, volume: 0.5 }, 4000, { transition: { kind: 'fade', durationMs: 400 } })],
      overlays: [newOverlay({ kind: 'color', color: '#ff0000', to: '#1b4332' }, 0)],
      texts: [newText('Halo', 0)],
      audio: [newAudio('music', ID, 0, 5000)],
    })
    full.clips[1].motionSpan = { from: 0.25, to: 1 }
    full.clips[0].look = { ...full.clips[0].look, brightness: -45, blur: 60 }
    full.texts.push(newText('Dipilih sendiri', 0, 3000, { style: { ...full.texts[0].style, box: { color: '#0b0b12', opacity: 0.7, radius: 0.5, auto: false } } }))
    full.audio.push({ ...newAudio('voice', ID, 0, 2000), effect: 'robot' })
    full.clips[0].line = 'Kalimat yang belum bersuara.'
    expect(through(full)).toEqual(full)
  })

  it('drops fields it does not know and pulls numbers into their range', () => {
    const clip = { ...newClip({ kind: 'image', assetId: ID }), zoom: 900, script: '<script>', durationMs: 12_345_678 }
    const read = through({ ...doc(), clips: [clip], secret: 1 })
    expect(read).not.toHaveProperty('secret')
    expect(read.clips[0]).not.toHaveProperty('script')
    expect(read.clips[0].zoom).toBeLessThanOrEqual(10)
    expect(read.clips[0].durationMs).toBeLessThanOrEqual(10 * VIDEO_MAX_MS)
  })

  it.each([
    ['nothing', null],
    ['another version', { ...doc(), version: 2 }],
    ['an unknown ratio', { ...doc(), ratio: '3:2' }],
    ['a file path as an id', { ...doc(), clips: [newClip({ kind: 'image', assetId: '../../etc/passwd' })] }],
    ['an unknown motion', { ...doc(), clips: [{ ...newClip({ kind: 'image', assetId: ID }), motion: 'explode' }] }],
    ['an unknown voice changer', { ...doc(), audio: [{ ...newAudio('voice', ID, 0, 2000), effect: 'vader' }] }],
    ['a colour that is not one', { ...doc(), background: 'url(https://jahat.example)' }],
    ['a length that is no number', { ...doc(), clips: [{ ...newClip({ kind: 'image', assetId: ID }), durationMs: 'lama' }] }],
    ['two items with one id', { ...doc(), clips: Array(2).fill(newClip({ kind: 'image', assetId: ID })) }],
    ['a list that never ends', { ...doc(), clips: Array.from({ length: 500 }, () => newClip({ kind: 'image', assetId: ID })) }],
  ])('refuses %s', (_, value) => {
    expect(() => through(value)).toThrow(InvalidVideoDoc)
  })
})

describe('timeline', () => {
  it('lets a transition overlap two clips, by at most half of the shorter', () => {
    const clips = [
      newClip({ kind: 'color', color: '#000000' }, 3000),
      newClip({ kind: 'color', color: '#111111' }, 400, { transition: { kind: 'fade', durationMs: 1000 } }),
      newClip({ kind: 'color', color: '#222222' }, 2000),
    ]
    expect(clipSpans({ clips }).map(({ startMs, endMs }) => [startMs, endMs])).toEqual([[0, 3000], [2800, 3200], [3200, 5200]])
  })

  it('is as long as its clips and voices, not its music', () => {
    const made = doc({
      clips: [newClip({ kind: 'image', assetId: ID }, 3000)],
      audio: [newAudio('music', ID, 0, 60_000), newAudio('voice', ID, 1000, 4000)],
    })
    expect(docDurationMs(made)).toBe(5000)
    expect(docAssetIds(made)).toEqual([ID])
  })
})
