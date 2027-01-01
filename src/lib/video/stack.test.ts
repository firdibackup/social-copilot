import { describe, expect, it } from 'vitest'
import { creditLines } from './compose'
import { newAudio, newCredit, newOverlay, newText } from './defaults'
import { MAX_DEPTH, type Clip, type Media, type VideoDoc } from './doc'
import { clip, doc } from './engine/test-doc'
import { lanes } from './engine/layers'
import { canLower, liftClip, lowerToTrack, type Files, type LiftOptions } from './stack'
import { clipSpans, docDurationMs } from './timeline'
import { parseVideoDoc } from './validate'

const film = (assetId: string, trimStartMs = 0): Media => ({ kind: 'video', assetId, trimStartMs, speed: 1, volume: 1 })
const files: Files = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, { width: 1080, height: 1920, durationMs: 20000, credit: '', sourceUrl: '' }]))
const options: LiftOptions = { files, name: 'Klip', depthLeft: MAX_DEPTH }
const line = (startMs: number, durationMs: number) => ({ ...newAudio('voice', 'f', startMs, durationMs, { voice: { name: 'v', text: 'x', ratePct: 0, clipId: 'b' } }), id: 'v' })
const three = (over: Partial<VideoDoc> = {}, b: Partial<Clip> = {}) =>
  doc({ clips: [clip('a', { media: film('a') }), clip('b', { media: film('b'), ...b }), clip('c', { media: film('c') })], ...over })
/** What the server would refuse to save must never come out of these. */
const valid = (value: VideoDoc) => parseVideoDoc(JSON.parse(JSON.stringify(value).replace(/"assetId":"(.)"/g, '"assetId":"00000000-0000-4000-8000-00000000000$1"')))
const lift = (from: VideoDoc, id: string, more: Partial<LiftOptions> = {}) => {
  const made = liftClip(from, id, { ...options, ...more })
  if (typeof made === 'string') throw new Error(made)
  valid(made.doc)
  return made.doc
}
const track = (value: VideoDoc) => clipSpans(value).map((span) => `${span.clip.id} ${span.startMs}-${span.endMs}`).join(', ')
const over = (value: VideoDoc) => value.overlays.map((item) => `${item.id} ${item.startMs}-${item.startMs + item.durationMs}`).join(', ')

describe('liftClip', () => {
  it('lays a clip over the one that follows, with its sound and filling the frame', () => {
    const made = lift(three(), 'b')
    expect([track(made), over(made)]).toEqual(['a 0-2000, c 2000-4000', 'b 2000-4000'])
    expect(made.overlays[0]).toMatchObject({ media: film('b'), width: 1, height: 1, radius: 0, enter: 'none' })
  })

  it('lays the last clip over the one before it', () => {
    expect(over(lift(three(), 'c'))).toBe('c 2000-4000')
  })

  it('stays over what it was dropped on when the track closes up', () => {
    expect(over(lift(three(), 'a', { atMs: 2500 }))).toBe('a 500-2500')
    expect(over(lift(three(), 'c', { atMs: 600 }))).toBe('c 600-2600')
  })

  it('refuses the only clip', () => {
    expect(liftClip(doc({ clips: [clip('a')] }), 'a', options)).toBe('only')
  })

  it('keeps every time of a narrated video: the clip before it plays on', () => {
    const from = three({ audio: [line(2000, 1800)], captions: { ...doc().captions, on: true, words: [{ text: 'x', startMs: 2100, endMs: 2500 }] } })
    const made = lift(from, 'b')
    expect([track(made), over(made)]).toEqual(['a 0-4000, c 4000-6000', 'b 2000-4000'])
    expect([made.audio, made.captions]).toEqual([from.audio, from.captions])
  })

  it('keeps the next clip in place through its transition', () => {
    const from = three({ audio: [line(2000, 1000)] })
    from.clips[2] = { ...from.clips[2], transition: { kind: 'fade', durationMs: 1000 } }
    const made = lift(from, 'b')
    expect(track(made)).toBe('a 0-4000, c 3000-5000')
    expect(docDurationMs(made)).toBe(docDurationMs(from))
  })

  it('takes the clip after the first, and a plain background when no film is long enough', () => {
    const first = three({ audio: [line(0, 1000)] })
    expect(track(lift(first, 'a'))).toBe('b 0-4000, c 4000-6000')
    const short: Files = { ...files, a: { ...files.a!, durationMs: 2000 }, c: { ...files.c!, durationMs: 2000 } }
    const made = lift(three({ audio: [line(2000, 1000)] }), 'b', { files: short })
    expect(made.clips.map((one) => [one.media.kind, one.durationMs])).toEqual([['video', 2000], ['color', 2000], ['video', 2000]])
  })

  it('takes its own title, credit and words along and shows both credits', () => {
    const from = three({
      texts: [{ ...newText('Judul', 2000, 2000), id: 'judul' }, { ...newCredit('Foto: B / CC0', 2000, 2000), id: 'kredit' }, { ...newCredit('Foto: C / CC0', 4000, 2000), id: 'kredit-c' }],
      captions: { ...doc().captions, on: true, words: [{ text: 'b', startMs: 2100, endMs: 2500 }, { text: 'c', startMs: 4600, endMs: 4900 }] },
    }, { credit: 'Foto: B / CC0' })
    from.clips[2] = { ...from.clips[2], credit: 'Foto: C / CC0' }
    const made = lift(from, 'b')
    const at = (id: string) => made.texts.find((item) => item.id === id)!
    expect([at('judul').startMs, at('kredit').startMs, at('kredit-c').startMs]).toEqual([2000, 2000, 2000])
    expect(at('kredit').transform.y).not.toBe(at('kredit-c').transform.y)
    expect(made.captions.words.map((word) => [word.text, word.startMs])).toEqual([['b', 2100], ['c', 2600]])
  })

  it('shows the same part of a wide picture as the clip did', () => {
    const wide: Files = { ...files, b: { ...files.b!, width: 1920, height: 1080 } }
    const box = (b: Partial<Clip>) => lift(three({}, b), 'b', { files: wide }).overlays[0]
    const cover = box({ focus: { x: 0, y: 0.5 } })
    expect(cover.width).toBe(1)
    expect(cover.crop!.left).toBeCloseTo(0)
    expect(1 - cover.crop!.right).toBeCloseTo(1080 / (1920 * (1920 / 1080)))
    const whole = box({ fit: 'blur' })
    expect([whole.width, whole.crop]).toEqual([1, undefined])
    expect(whole.height).toBeCloseTo((1080 * 1080) / 1920 / 1920)
  })

  it('keeps a mirrored clip mirrored', () => {
    const made = lift(three({}, { flipX: true }), 'b')
    expect(made.overlays[0].media).toMatchObject({ kind: 'group', clips: [{ flipX: true, media: film('b') }] })
    const back = lowerToTrack(made, 'b', 2000, files)!.doc
    expect(back.clips.find((one) => one.id === 'b')).toMatchObject({ flipX: true, media: film('b') })
  })

  it('goes behind what already lay there, or to the row it was dropped on', () => {
    const from = three({ overlays: [{ ...newOverlay({ kind: 'image', assetId: 'd' }, 0, 1000), id: 'o' }], texts: [{ ...newText('T', 0, 6000), id: 't' }] })
    const rows = (value: VideoDoc) => lanes(value).map((row) => row.ids.join('+')).join(' | ')
    expect(rows(lift(from, 'b'))).toBe('b+o | t')
    expect(rows(lift(from, 'b', { spot: { onto: 0 } }))).toBe('b+o | t')
    expect(rows(lift(from, 'b', { spot: { gap: 2 } }))).toBe('o | t | b')
  })
})

it('still names the maker of what lies on top in the caption', () => {
  const own: Files = { ...files, b: { ...files.b!, credit: 'Foto: B / CC0', sourceUrl: 'https://x.test/b' } }
  expect(creditLines(lift(three(), 'b', { files: own }), own)).toEqual(['Foto: B / CC0 https://x.test/b'])
})

describe('lowerToTrack', () => {
  it('puts a lifted clip back at the nearest cut', () => {
    const made = lowerToTrack(lift(three(), 'b'), 'b', 2100, files)!
    valid(made.doc)
    expect([track(made.doc), made.doc.overlays]).toEqual(['a 0-2000, b 2000-4000, c 4000-6000', []])
  })

  it('moves the credit under the clip it belongs to', () => {
    const own: Files = { ...files, b: { ...files.b!, credit: 'Foto: B / CC0' } }
    const from = three({ texts: [{ ...newCredit('Foto: B / CC0', 2000, 2000), id: 'kredit' }] }, { credit: 'Foto: B / CC0' })
    const made = lowerToTrack(lift(from, 'b', { files: own }), 'b', 0, own)!.doc
    expect(track(made)).toBe('b 0-2000, a 2000-4000, c 4000-6000')
    expect(made.texts).toMatchObject([{ id: 'kredit', startMs: 0, durationMs: 2000 }])
    expect(made.clips[0].credit).toBe('Foto: B / CC0')
  })

  it('refuses what the video has no room for, and shapes', () => {
    const from = doc({ clips: [clip('a', { durationMs: 170000 })], overlays: [{ ...newOverlay({ kind: 'image', assetId: 'd' }, 0, 20000), id: 'o' }] })
    expect(lowerToTrack(from, 'o', 0, files)).toBeNull()
    expect(canLower({ ...from.overlays[0], media: { kind: 'adjust' } })).toBe(false)
  })
})
