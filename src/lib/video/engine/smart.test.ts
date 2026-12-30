import { describe, expect, it } from 'vitest'
import { emptyDoc, newClip } from '../defaults'
import type { AudioItem, Clip, VideoDoc } from '../doc'
import { clipSpans } from '../timeline'
import { autoColor, beatsOf, difference, joinsOnBeats, jumps, pauses, speedCurve, SPEED_CURVES, splitMany, type Sound, type SpeedCurve } from './smart'

const RATE = 24_000
const ids = () => { let next = 0; return () => `n${next++}` }
/** Noise that is heard in these parts only. */
function sound(seconds: number, parts: readonly (readonly [number, number])[]): Sound {
  const samples = new Float32Array(seconds * RATE)
  for (const [from, to] of parts) for (let i = Math.round(from * RATE); i < to * RATE; i++) samples[i] = 0.4 * Math.sin(i * 0.31) * Math.cos(i * 0.017)
  return { samples, rate: RATE }
}
const film = (id: string, durationMs: number, speed = 1): Clip => ({ ...newClip({ kind: 'video', assetId: 'f', trimStartMs: 1000, speed, volume: 0 }, durationMs), id })
const line = (id: string, assetId: string, startMs: number, durationMs: number) => ({ id, role: 'voice', assetId, startMs, durationMs, trimStartMs: 0, volume: 1, fadeInMs: 0, fadeOutMs: 0, duck: false }) as AudioItem

describe('pauses', () => {
  it('finds the quiet between words and between lines, and leaves a breath', () => {
    const doc: VideoDoc = { ...emptyDoc(), clips: [film('a', 9000)], audio: [line('1', 'x', 0, 4000), line('2', 'y', 5000, 2000)] }
    const found = pauses(doc, new Map([['x', sound(4, [[0.2, 1], [2, 4]])], ['y', sound(2, [[0, 2]])]]))
    expect(found.map(({ fromMs, toMs }) => [Math.round(fromMs), Math.round(toMs)])).toEqual([[1120, 1880], [4120, 4880]])
  })

  it('leaves alone what could not be read', () => {
    const doc: VideoDoc = { ...emptyDoc(), clips: [film('a', 9000)], audio: [line('1', 'x', 0, 4000)] }
    expect(pauses(doc, new Map())).toEqual([])
  })
})

describe('beats', () => {
  it('hears 120 beats a minute where they are', () => {
    const drum = sound(10, [[0, 10]])
    // Each stroke dies away, as a drum does; a tone that stops at once would sound like a second one.
    drum.samples.forEach((value, i) => { drum.samples[i] = value * Math.exp(-(((i / RATE) % 0.5) * 40)) })
    const beats = beatsOf(drum)
    expect(beats.length).toBeGreaterThan(16)
    for (const ms of beats) expect(Math.min(ms % 500, 500 - (ms % 500))).toBeLessThanOrEqual(30)
  })

  it('hears none in silence', () => expect(beatsOf(sound(5, []))).toEqual([]))

  it('puts the joins on them', () => {
    const doc = { ...emptyDoc(), clips: [film('a', 1400), film('b', 1800), film('c', 1000)].map((clip) => ({ ...clip, transition: { kind: 'none' as const, durationMs: 0 } })) }
    expect(clipSpans(joinsOnBeats(doc, [500, 1000, 1500, 2000, 2500, 3000], () => 60_000)).map((span) => span.startMs)).toEqual([0, 1500, 3000])
  })
})

describe('joins inside a film', () => {
  it('are the sudden changes, not the steady ones', () => {
    expect(jumps([0.01, 0.02, 0.3, 0.02, 0.01])).toEqual([2])
    expect(jumps([0.1, 0.11, 0.12, 0.1, 0.11])).toEqual([])
    expect(difference([0, 0], [255, 0])).toBe(0.5)
  })

  it('cut the clip there', () => {
    const made = splitMany({ ...emptyDoc(), clips: [film('a', 5000)] }, 'a', [3000, 1000, 1050], ids())
    expect(made.doc.clips.map((clip) => clip.durationMs)).toEqual([1000, 2000, 2000])
  })
})

describe('speed curves', () => {
  it.each(Object.keys(SPEED_CURVES) as SpeedCurve[])('%s shows the whole film once, without a jump', (name) => {
    const made = speedCurve({ ...emptyDoc(), clips: [film('a', 8000, 1.25)] }, 'a', name, ids())!
    let at = 1000
    for (const { durationMs, media } of made.doc.clips) {
      if (media.kind !== 'video') throw new Error('film')
      expect(Math.abs(media.trimStartMs - at)).toBeLessThan(2)
      expect(durationMs).toBeGreaterThanOrEqual(200)
      at += durationMs * media.speed
    }
    expect(Math.abs(at - 11_000)).toBeLessThan(120)
    expect(new Set(made.doc.clips.map((clip) => clip.group)).size).toBe(1)
  })

  it('needs a film with room for it', () => {
    expect(speedCurve({ ...emptyDoc(), clips: [film('a', 300)] }, 'a', 'hero', ids())).toBeNull()
    expect(speedCurve({ ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#000000' })] }, 'x', 'hero', ids())).toBeNull()
  })
})

it('brightens a dark, yellow picture and leaves a balanced one nearly alone', () => {
  const pixels = (tone: (share: number) => [number, number, number]) => Array.from({ length: 400 }, (_, i) => [...tone(i / 399).map((v) => Math.round(v * 255)), 255]).flat()
  const dark = autoColor(pixels((x) => [x * 0.5, x * 0.42, x * 0.25]))
  expect(dark.exposure).toBeGreaterThan(0.3)
  expect(dark.temperature).toBeLessThan(-0.2)
  const even = autoColor(pixels((x) => [x, x, x]))
  expect(Math.abs(even.exposure ?? 0)).toBeLessThan(0.1)
  expect(even.temperature ?? 0).toBe(0)
  expect(autoColor([])).toEqual({})
})
