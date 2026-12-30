import { describe, expect, it } from 'vitest'
import { emptyDoc, newAudio, newClip, newId } from './defaults'
import type { VideoDoc } from './doc'
import { decodeText, isFiller, placeSubtitles, readSubtitles, withoutFillers, writeSubtitles } from './srt'
import { docDurationMs } from './timeline'
import { parseVideoDoc } from './validate'

const ID = '0f72cb58-dd04-4e85-bb7a-850895de20cd'
const SRT = '\uFEFF1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Halo</i> semua\r\napa kabar?\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n{\\an8}Tahun\r\n2026\r\n'

describe('reading a subtitle file', () => {
  it('reads SRT: two lines are one cue, style marks and numbers go, a number that is said stays', () => {
    expect(readSubtitles(SRT)).toEqual([
      { startMs: 1000, endMs: 2500, text: 'Halo semua apa kabar?' },
      { startMs: 3000, endMs: 4000, text: 'Tahun 2026' },
    ])
  })

  it('reads VTT with settings behind the time and signs written as names', () => {
    expect(readSubtitles('WEBVTT\n\nNOTE bukan teks\n\npembuka\n00:01.250 --> 00:02.000 align:start position:0%\nA &lt; B &amp; C\n')).toEqual([{ startMs: 1250, endMs: 2000, text: 'A < B & C' }])
  })

  it('reads plain lines with a time in front, each until the next, six seconds at most', () => {
    expect(readSubtitles('0:05 Halo\n[0:07] - Lagi\n1:00:00:15 Jauh\n')).toEqual([
      { startMs: 5000, endMs: 7000, text: 'Halo' }, { startMs: 7000, endMs: 13000, text: 'Lagi' }, { startMs: 3_600_500, endMs: 3_603_500, text: 'Jauh' },
    ])
  })

  it('finds nothing where there is no time', () => expect(readSubtitles('Halo semua\n\n12 orang datang')).toEqual([]))

  it('reads UTF-16 and old Windows letters', () => {
    expect(decodeText(new Uint8Array([0xff, 0xfe, 0x48, 0, 0x69, 0]))).toBe('Hi')
    expect(decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBe('café')
    expect(decodeText(new TextEncoder().encode('Привет'))).toBe('Привет')
  })
})

describe('subtitles in the video', () => {
  it('come back the same after writing and reading, SRT and VTT', () => {
    const doc = placeSubtitles(emptyDoc(), [{ startMs: 1000, endMs: 2500, text: 'Halo <semua> & kamu' }, { startMs: 3000, endMs: 4000, text: 'Tahun 2026' }])
    expect(writeSubtitles(doc, 'srt')).toContain('1\r\n00:00:01,000 --> 00:00:0')
    expect(writeSubtitles(doc, 'vtt').startsWith('WEBVTT\r\n\r\n00:00:01.000 --> ')).toBe(true)
    const said = (file: string) => readSubtitles(file).map((line) => line.text).join(' ')
    expect(said(writeSubtitles(doc, 'vtt'))).toBe('Halo <semua> & kamu Tahun 2026')
  })

  it('can always be saved: past the longest video, without spaces, or far too many', () => {
    const doc = placeSubtitles(emptyDoc(), [
      ...Array.from({ length: 900 }, (_, i) => ({ startMs: i * 100, endMs: i * 100 + 100, text: 'dua kata' })),
      { startMs: 100_000, endMs: 101_000, text: '字'.repeat(200) }, { startMs: 9_000_000, endMs: 9_001_000, text: 'jauh' },
    ])
    expect(doc.captions.words).toHaveLength(1200)
    expect(parseVideoDoc(JSON.parse(JSON.stringify(doc))).captions).toEqual(doc.captions)
    const long = placeSubtitles(emptyDoc(), [{ startMs: 0, endMs: 1000, text: '字'.repeat(200) }]).captions.words
    expect(long.map((word) => word.text).join('')).toBe('字'.repeat(200))
    expect(Math.max(...long.map((word) => word.text.length))).toBeLessThanOrEqual(60)
  })
})

describe('filler words', () => {
  it('knows them, also drawn out, and leaves real words alone', () => {
    for (const word of ['Eh,', 'emmm...', 'Hmmm', 'eeee', 'anu', 'UM', 'えっと', '음']) expect(isFiller(word), word).toBe(true)
    for (const word of ['', '2026', 'emas', 'Ema', 'aku', 'uang', 'era', 'maaf', 'e', 'hamil']) expect(isFiller(word), word).toBe(false)
  })

  it('takes them out of every track, and the line still ends where it did', () => {
    const word = (text: string, startMs: number, more = {}) => ({ text, startMs, endMs: startMs + 400, ...more })
    const doc: VideoDoc = {
      ...emptyDoc(), clips: [newClip({ kind: 'image', assetId: ID }, 4000)], audio: [newAudio('voice', ID, 0, 4000)],
      captions: { ...emptyDoc().captions, on: true, words: [word('eh', 0), word('halo', 500), word('semua', 1000), word('emmm', 1500, { end: true }), word('ini', 2000)] },
    }
    const after = withoutFillers(doc, newId)!
    expect(after.captions.words).toEqual([word('halo', 100), word('semua', 600, { end: true }), word('ini', 1200)])
    expect(docDurationMs(after)).toBe(3200)
    expect(after.audio.reduce((sum, item) => sum + item.durationMs, 0)).toBe(3200)
    expect(parseVideoDoc(JSON.parse(JSON.stringify(after))).captions).toEqual(after.captions)
  })

  it('says no when that makes more parts than a video may have', () => {
    const words = Array.from({ length: 170 }, (_, i) => ({ text: i % 2 ? 'eh' : 'kata', startMs: i * 1000, endMs: i * 1000 + 500 }))
    const doc = { ...emptyDoc(), clips: [newClip({ kind: 'image', assetId: ID }, 170_000)], audio: [newAudio('voice', ID, 0, 85_000), ...Array.from({ length: 130 }, () => newAudio('sfx', ID, 0, 500))] }
    expect(withoutFillers({ ...doc, captions: { ...doc.captions, words } }, newId)).toBeNull()
  })
})
