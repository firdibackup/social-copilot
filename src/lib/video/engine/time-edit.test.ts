import { describe, expect, it } from 'vitest'
import type { AudioItem } from '../doc'
import { duplicate, moveItem, remove, reorderClip, setSpeed, snap, snapMove, snapPoints, split, trim } from './edit'
import { clip, doc, text } from './test-doc'
import { activeClips, clipSpans, frameCount, projectDurationMs, videoNeeds } from './time'

const video = (trimStartMs = 0, speed = 1) => ({ kind: 'video' as const, assetId: 'v', trimStartMs, speed, volume: 1 })
const fade = { kind: 'fade' as const, durationMs: 500 }
const voice = (id: string, startMs: number, clipId: string): AudioItem => ({
  id, role: 'voice', assetId: id, startMs, durationMs: 1000, trimStartMs: 0, volume: 1, fadeInMs: 0, fadeOutMs: 0, duck: false,
  voice: { name: 'Ardi', text: 'halo', ratePct: 0, clipId },
})

/** A frame with film behind it, on a clip of colour. */
const behind = () => doc({ clips: [clip('a', { frame: { color: '#101010', to: '#101010', accent: '#ffffff', aspect: 1.5, top: 0.3, plain: true, film: { kind: 'video', assetId: 'f', trimStartMs: 1000, speed: 0.5, volume: 0 } } })] })

const three = () => doc({ clips: [clip('a'), clip('b', { transition: fade, media: video(1000, 2) }), clip('c', { transition: fade })] })

describe('time', () => {
  it('overlaps clips by their transition', () => {
    expect(clipSpans(three()).map((span) => [span.startMs, span.endMs])).toEqual([[0, 2000], [1500, 3500], [3000, 5000]])
    expect(projectDurationMs(three())).toBe(5000)
    expect(frameCount(three())).toBe(150)
  })

  it('shows both clips halfway through a transition', () => {
    const active = activeClips(clipSpans(three()), 1750)!
    expect([active.previous!.clip.id, active.current.clip.id, active.progress]).toEqual(['a', 'b', 0.5])
    expect(activeClips(clipSpans(three()), 1400)!.previous).toBeNull()
  })

  it('reads a video at trim + time × speed', () => {
    expect(videoNeeds(three(), 2000)).toEqual([{ itemId: 'b', assetId: 'v', localMs: 500, sourceMs: 2000 }])
  })

  it('reads the film behind a framed picture too', () => {
    expect(videoNeeds(behind(), 600)).toEqual([{ itemId: 'a:behind', assetId: 'f', localMs: 600, sourceMs: 1300 }])
  })
})

describe('edit', () => {
  it('splits a video clip without changing what plays when', () => {
    const next = split(three(), 'b', 2500, 'b2')
    expect(next.clips.map((c) => [c.id, c.durationMs])).toEqual([['a', 2000], ['b', 1000], ['b2', 1000], ['c', 2000]])
    expect(videoNeeds(next, 2600)[0].sourceMs).toBe(videoNeeds(three(), 2600)[0].sourceMs)
    expect(projectDurationMs(next)).toBe(5000)
  })

  it('keeps the film behind a frame where it was, through a cut and a trim of the start', () => {
    const next = split(behind(), 'a', 1000, 'a2')
    expect(next.clips.map((one) => one.frame?.film?.trimStartMs)).toEqual([1000, 1500])
    expect(trim(behind(), 'a', 'start', 400).clips[0].frame?.film?.trimStartMs).toBe(1200)
  })

  it('refuses a cut that would leave a sliver', () => {
    const before = three()
    expect(split(before, 'b', 1600, 'x')).toBe(before)
  })

  it('splits a text with keyframes without a jump', () => {
    const before = doc({ clips: [clip('a')], texts: [text('t', { keyframes: [{ atMs: 0, ease: 'linear', x: 0 }, { atMs: 2000, ease: 'linear', x: 1 }] })] })
    const [first, second] = split(before, 't', 500, 't2').texts
    expect(first.keyframes.at(-1)).toMatchObject({ atMs: 500, x: 0.25 })
    expect(second.keyframes[0]).toMatchObject({ atMs: 0, x: 0.25 })
    expect(second.keyframes.at(-1)).toMatchObject({ atMs: 1500, x: 1 })
  })

  it('trims the start of a video clip into its source', () => {
    const next = trim(three(), 'b', 'start', 400)
    expect(next.clips[1]).toMatchObject({ durationMs: 1600, media: { trimStartMs: 1800 } })
  })

  it('does not trim past the end of the source', () => {
    expect(trim(three(), 'b', 'end', 10_000, 7000).clips[1].durationMs).toBe(3000)
  })

  it('keeps a voice line on its clip when the order changes, and removes it with the clip', () => {
    const before = doc({ ...three(), audio: [voice('s', 3100, 'c')] })
    before.captions.words = [{ text: 'halo', startMs: 3200, endMs: 3600 }]
    const moved = reorderClip(before, 'c', 0)
    expect(moved.audio[0].startMs).toBe(100)
    expect(moved.captions.words[0]).toMatchObject({ startMs: 200, endMs: 600 })
    const gone = remove(before, 'c')
    expect(gone.audio).toEqual([])
    expect(gone.captions.words).toEqual([])
  })

  it('gives the second half its voice line on a split', () => {
    const next = split(doc({ ...three(), audio: [voice('s', 2500, 'b')] }), 'b', 2500, 'b2')
    expect(next.audio[0]).toMatchObject({ startMs: 2500, voice: { clipId: 'b2' } })
  })

  it('changes speed, duplicates and moves', () => {
    expect(setSpeed(three(), 'b', 4).clips[1].durationMs).toBe(1000)
    expect(duplicate(three(), 'a', 'a2').clips.map((c) => c.id)).toEqual(['a', 'a2', 'b', 'c'])
    expect(moveItem(doc({ clips: [clip('a')], texts: [text('t', { durationMs: 500 })] }), 't', 700).texts[0].startMs).toBe(700)
  })

  it('snaps to the nearest edge', () => {
    const points = snapPoints(three(), 'c', 4200)
    expect(points).toEqual([0, 1500, 2000, 3500, 4200, 5000])
    expect(snap(1540, points, 100)).toEqual({ ms: 1500, snappedTo: 1500 })
    expect(snapMove(2900, 590, points, 100)).toEqual({ startMs: 2910, snappedTo: 3500 })
  })
})
