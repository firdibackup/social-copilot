import { describe, expect, it } from 'vitest'
import { COMPONENT_GROUPS, componentFrom } from '../component-looks'
import { VIDEO_SIZES, type AudioItem, type Component, type VideoDoc, type VideoRatio } from '../doc'
import { docAssetIds, docDurationMs } from '../timeline'
import { parseComponent, parseVideoDoc } from '../validate'
import { combine, componentOf, fullLength, insideMs, opened, openPath, outsideMs, putBack, takeApart, wholeFrame, withComponent } from './components'
import { clip, doc, text } from './test-doc'

const PHOTO = '00000000-0000-4000-8000-000000000001'
const VOICE = '00000000-0000-4000-8000-000000000002'
const photo = (id: string, ms = 2000) => clip(id, { durationMs: ms, media: { kind: 'image', assetId: PHOTO } })
const voice = (over: Partial<AudioItem> = {}): AudioItem => ({
  id: 'v', role: 'voice', assetId: VOICE, startMs: 2500, durationMs: 1000, trimStartMs: 0, volume: 1, fadeInMs: 0, fadeOutMs: 0, duck: false, voice: null, ...over,
})
const three = (over: Partial<VideoDoc> = {}) => doc({ clips: [photo('a'), photo('b'), photo('c')], ...over })
const made = (value: VideoDoc | string): VideoDoc => { if (typeof value === 'string') throw new Error(value); return value }
const inside = (value: VideoDoc, id = 'k') => componentOf(value, id)!
/** Read back it is the same project again. */
const readable = (value: VideoDoc) => {
  const once = parseVideoDoc(JSON.parse(JSON.stringify(value)))
  expect(docAssetIds(once)).toEqual(docAssetIds(value))
  expect(docDurationMs(once)).toBe(docDurationMs(value))
  return JSON.stringify(parseVideoDoc(once)) === JSON.stringify(once)
}
let n = 0
const newId = () => `baru-${++n}`

describe('combine', () => {
  it('makes one clip of clips that follow each other, with what lies on them, and keeps the length', () => {
    const before = three({ texts: [text('t', { startMs: 2300, durationMs: 1200 })], audio: [voice()] })
    const after = made(combine(before, ['b', 'c', 't', 'v'], 'Isi', 'k'))
    expect(after.clips.map(({ id }) => id)).toEqual(['a', 'k'])
    expect([after.texts, after.audio]).toEqual([[], []])
    expect(inside(after)).toMatchObject({ name: 'Isi', clips: [{ id: 'b' }, { id: 'c' }], texts: [{ id: 't', startMs: 300 }], audio: [{ id: 'v', startMs: 500 }] })
    expect(docDurationMs(after)).toBe(docDurationMs(before))
    expect(docAssetIds(after).toSorted()).toEqual([PHOTO, VOICE])
    expect(readable(after)).toBe(true)
  })

  it('makes a layer when no clip is chosen, as long as its items', () => {
    const after = made(combine(three({ texts: [text('t', { startMs: 500, durationMs: 1000 }), text('u', { startMs: 1000, durationMs: 2000 })] }), ['t', 'u'], 'Judul', 'k'))
    expect(after.overlays).toMatchObject([{ id: 'k', startMs: 500, durationMs: 2500, width: 1, height: 1 }])
  })

  it('leaves the music on its track', () => {
    const after = made(combine(three({ audio: [voice({ role: 'music', startMs: 0 })] }), ['a', 'v'], 'Isi', 'k'))
    expect(after.audio.map(({ id }) => id)).toEqual(['v'])
  })

  it('refuses nothing, clips with one left out between them, and something that hangs outside its clips', () => {
    expect(combine(three(), [], 'x', 'k')).toBe('nothing')
    expect(combine(three(), ['a', 'c'], 'x', 'k')).toBe('gap')
    expect(combine(three({ texts: [text('t', { startMs: 0, durationMs: 1000 })] }), ['b', 't'], 'x', 'k')).toBe('outside')
  })

  it('goes three deep and no further', () => {
    let now = doc({ clips: [photo('a')] })
    for (const id of ['k1', 'k2', 'k3']) now = made(combine(now, [now.clips[0].id], id, id))
    expect(combine(now, ['k3'], 'x', 'k4')).toBe('deep')
    expect(readable(now)).toBe(true)
    const deeper = { ...now, clips: [{ ...now.clips[0], media: { ...inside(now, 'k3'), clips: now.clips } }] }
    expect(() => parseVideoDoc(JSON.parse(JSON.stringify(deeper)))).toThrow('media.kind')
  })
})

describe('an open component', () => {
  const whole = made(combine(three({ texts: [text('t', { startMs: 2300, durationMs: 1200 })] }), ['b', 't'], 'Isi', 'k'))

  it('puts what was edited back, and the clip lasts as long as its contents', () => {
    const view = opened(whole, ['k'])!
    expect(view.clips.map(({ id }) => id)).toEqual(['b'])
    const after = putBack(whole, ['k'], { ...view, clips: [...view.clips, photo('d', 1500)] })
    expect(inside(after).clips.map(({ id }) => id)).toEqual(['b', 'd'])
    expect(after.clips.map(({ durationMs }) => durationMs)).toEqual([2000, 3500, 2000])
  })

  it('finds the same moment inside and outside, also when it plays faster', () => {
    expect(insideMs(whole, 'k', 2700)).toBe(700)
    expect(outsideMs(whole, 'k', 700)).toBe(2700)
    const fast = withComponent(whole, 'k', (media) => ({ ...media, speed: 2 }))
    expect(insideMs(fast, 'k', 2300)).toBe(600)
  })

  it('stands on the project again when the component is gone', () => {
    expect(openPath(whole, ['k'])).toEqual(['k'])
    expect(openPath(three(), ['k'])).toEqual([])
  })
})

describe('takeApart', () => {
  it('gives the items back where and when they were', () => {
    const before = three({ texts: [text('t', { startMs: 2300, durationMs: 1200 })], audio: [voice()] })
    const { doc: after, ids } = takeApart(made(combine(before, ['b', 't', 'v'], 'Isi', 'k')), 'k', newId, 9 / 16)!
    expect(after.clips.map(({ durationMs }) => durationMs)).toEqual([2000, 2000, 2000])
    expect(after.texts).toMatchObject([{ startMs: 2300, durationMs: 1200, transform: before.texts[0].transform }])
    expect(after.audio).toMatchObject([{ startMs: 2500, durationMs: 1000 }])
    expect(ids).toHaveLength(3)
    expect(readable(after)).toBe(true)
  })

  it('moves the items along with a layer that was moved and scaled', () => {
    const layer = made(combine(three({ texts: [text('t', { startMs: 0, durationMs: 1000, transform: { x: 0.5, y: 0.25, scale: 1, rotation: 0, opacity: 1 } })] }), ['t'], 'x', 'k'))
    const moved = { ...layer, overlays: layer.overlays.map((item) => ({ ...item, transform: { ...item.transform, x: 0.6, y: 0.6, scale: 0.5 } })) }
    expect(takeApart(moved, 'k', newId, 9 / 16)!.doc.texts[0].transform).toMatchObject({ x: 0.6, y: 0.475, scale: 0.5 })
  })
})

describe('ready-made components', () => {
  const looks = COMPONENT_GROUPS.flatMap((group) => [...group.looks])
  it('pass the rules of a project in every shape and language, and take apart', () => {
    expect(new Set(looks.map(({ id }) => id)).size).toBe(looks.length)
    for (const look of looks) for (const ratio of Object.keys(VIDEO_SIZES) as VideoRatio[]) for (const locale of ['id', 'en'] as const) {
      const media = componentFrom(look, ratio, locale)
      const read = parseComponent(JSON.parse(JSON.stringify(media)))
      const sizes = ({ overlays, texts }: Component) => [...overlays.flatMap((item) => [item.width, item.height, item.transform.scale]), ...texts.map((item) => item.width)].map((value) => value.toFixed(4))
      expect(sizes(read), `${look.id} ${ratio}`).toEqual(sizes(media))
      expect(takeApart(doc({ ratio, clips: [photo('a', 5000)], overlays: [wholeFrame(media, 0, 4000, 'k')] }), 'k', newId, 1)).not.toBeNull()
    }
  })
})

describe('parseComponent', () => {
  const media: Component = { kind: 'group', name: 'x', trimStartMs: 1000, speed: 2, volume: 1, clips: [photo('a', 5000)], overlays: [], texts: [], audio: [] }
  it('takes a component only', () => {
    expect(parseComponent(media)).toEqual(media)
    expect(fullLength(media)).toBe(2000)
    expect(() => parseComponent({ kind: 'image', assetId: PHOTO })).toThrow('kind')
    expect(() => parseComponent(null)).toThrow('media')
  })
})
