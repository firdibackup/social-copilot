import { describe, expect, it } from 'vitest'
import type { AudioItem, VideoDoc } from '../doc'
import { clampMove, cutTargets, dropIndex, duplicateMany, fitZoom, FRAME_MS, frameAtOrAfter, joints, keepStarts, moveMany, nearestJoint, nudge, removeMany, rulerStep, showClipAt, snapMany, splitAt, stackRows, transitionsToAll, trimAt, zoomAt } from './arrange'
import { snapPoints } from './edit'
import { clip, doc, text } from './test-doc'

const voice = (id: string, startMs: number, clipId: string | null = null): AudioItem => ({
  id, role: 'voice', assetId: 'v', startMs, durationMs: 1000, trimStartMs: 0, volume: 1, fadeInMs: 0, fadeOutMs: 0, duck: false,
  voice: { name: 'id-ID-GadisNeural', text: id, ratePct: 0, clipId },
})
const word = (textOf: string, startMs: number) => ({ text: textOf, startMs, endMs: startMs + 200 })
const project = (): VideoDoc => doc({
  clips: [clip('c1'), clip('c2'), clip('c3')],
  texts: [text('t1', { startMs: 1000 }), text('t2', { startMs: 3000 })],
  audio: [voice('a1', 0), voice('a2', 1000)],
  captions: { ...doc().captions, on: true, words: [word('satu', 100), word('dua', 1100)] },
})
let n = 0
const newId = () => `n${++n}`

describe('a selection', () => {
  it('moves together and keeps its spacing', () => {
    const moved = moveMany(project(), ['t1', 't2'], 500)
    expect(moved.texts.map((item) => item.startMs)).toEqual([1500, 3500])
    expect(clampMove(project(), ['t1', 't2'], -5000)).toBe(-1000)
    expect(moveMany(project(), ['c1'], 500)).toEqual(project())
  })

  it('takes the words of its voice lines, once each', () => {
    const moved = moveMany(project(), ['a1', 'a2'], 1000)
    expect(moved.captions.words.map((entry) => entry.startMs)).toEqual([1100, 2100])
    const one = moveMany(project(), ['a2'], 2000)
    expect(one.captions.words.map((entry) => [entry.text, entry.startMs])).toEqual([['satu', 100], ['dua', 3100]])
  })

  it('snaps by whichever edge is closest', () => {
    const points = snapPoints(project(), new Set(['t1', 't2']))
    expect(points).not.toContain(3000)
    expect(snapMany(project(), ['t1'], 960, points, 80)).toEqual({ deltaMs: 1000, snappedTo: 2000 })
    expect(snapMany(project(), ['t1'], 500, points, 80)).toEqual({ deltaMs: 500, snappedTo: null })
  })

  it('cuts what is selected under the playhead, else the clip', () => {
    expect(cutTargets(project(), ['t1'], 1500)).toEqual(['t1'])
    expect(cutTargets(project(), ['t2'], 1500)).toEqual(['c1'])
    const cut = splitAt(project(), [], 3000, newId)
    expect(cut.doc.clips).toHaveLength(4)
    expect(cut.ids).toHaveLength(1)
    expect(splitAt(project(), [], 2100, newId)).toMatchObject({ tooClose: true, ids: [] })
  })

  it('trims to the playhead, and a clip trimmed from the front takes the playhead with it', () => {
    const front = trimAt(project(), [], 2500, 'before')
    expect(front.doc.clips[1].durationMs).toBe(1500)
    expect(front.atMs).toBe(2000)
    const back = trimAt(project(), ['t1'], 2500, 'after')
    expect(back.doc.texts[0].durationMs).toBe(1500)
    expect(back.atMs).toBe(2500)
    expect(trimAt(project(), [], 3900, 'before').tooClose).toBe(true)
  })

  it('copies and deletes many, and only switches subtitles off', () => {
    const copied = duplicateMany(project(), ['t1', 't2'], newId)
    expect(copied.doc.texts).toHaveLength(4)
    expect(copied.ids).toHaveLength(2)
    const long = doc({ clips: [clip('c1', { durationMs: 120_000 })] })
    expect(duplicateMany(long, ['c1'], newId)).toMatchObject({ full: true, ids: [] })
    const gone = removeMany(project(), ['t1', 'captions'])
    expect(gone).toMatchObject({ removed: 1, captionsOff: true })
    expect(gone.doc.captions.words).toHaveLength(2)
  })

  it('nudges by a frame, and swaps a clip with its neighbour', () => {
    let stepped = project()
    for (let i = 0; i < 3; i++) stepped = nudge(stepped, ['t1'], 1)
    expect(stepped.texts[0].startMs).toBe(1100)
    expect(nudge(project(), ['c1'], 1).clips.map((entry) => entry.id)).toEqual(['c2', 'c1', 'c3'])
    expect(nudge(project(), ['c1'], -1)).toEqual(project())
  })
})

describe('the timeline view', () => {
  it('drops a clip by where the pointer is', () => {
    expect(dropIndex(project(), 'c1', 100)).toBe(0)
    expect(dropIndex(project(), 'c1', 3500)).toBe(1)
    expect(dropIndex(project(), 'c1', 5900)).toBe(2)
  })

  it('knows the joints and their transitions', () => {
    const short = transitionsToAll(doc({ clips: [clip('c1'), clip('c2', { durationMs: 600 }), clip('c3')] }), [{ kind: 'fade', durationMs: 400 }, { kind: 'zoom', durationMs: 200 }])
    expect(joints(short).map((joint) => [joint.kind, joint.playsMs, joint.shortened])).toEqual([['fade', 300, true], ['zoom', 200, false]])
    expect(short.clips[0].transition.kind).toBe('none')
    expect(nearestJoint(short, 2500)!.clipId).toBe('c3')
    expect(nearestJoint(doc({ clips: [clip('c1')] }), 0)).toBeNull()
  })

  it('keeps every clip where it was when transitions come, change and go', () => {
    const film = { kind: 'video' as const, assetId: 'f', trimStartMs: 500, speed: 1, volume: 0 }
    const start = doc({ clips: [clip('c1'), clip('c2', { media: film }), clip('c3')] })
    const starts = (of: VideoDoc) => joints(of).map((joint) => joint.atMs - joint.playsMs / 2)
    const faded = keepStarts(start, transitionsToAll(start, [{ kind: 'fade', durationMs: 400 }]), () => 9000)
    expect(starts(faded)).toEqual(starts(start))
    expect(faded.clips.map((one) => one.durationMs - 400)).toEqual([start.clips[0].durationMs, start.clips[1].durationMs, start.clips[2].durationMs - 400])
    expect(keepStarts(faded, transitionsToAll(faded, [{ kind: 'none', durationMs: 400 }]), () => 9000).clips.map((one) => one.durationMs)).toEqual(start.clips.map((one) => one.durationMs))
    // The film's file ends 100 ms after the clip does.
    const short = keepStarts(start, transitionsToAll(start, [{ kind: 'fade', durationMs: 400 }]), () => 500 + start.clips[1].durationMs + 100)
    expect(short.clips[1].durationMs).toBe(start.clips[1].durationMs + 100)
  })

  it('zooms around the pointer and fits the whole video', () => {
    // At 40 px/s the pointer is on 10 s; it still is at 80 px/s.
    expect(zoomAt(40, 80, 300, 100)).toBe(700)
    expect(fitZoom(30_000, 924)).toBe(30)
    expect(fitZoom(100, 100_000)).toBe(300)
    expect([8, 56, 200].map(rulerStep)).toEqual([10, 1, 0.5])
  })

  it('stacks what overlaps', () => {
    expect(stackRows([{ startMs: 0, durationMs: 100 }, { startMs: 50, durationMs: 100 }, { startMs: 100, durationMs: 50 }])).toEqual([0, 1, 0])
  })
})

describe('jumping to a start', () => {
  it('lands on the first frame at or after it, never the one before', () => {
    expect(frameAtOrAfter(6500)).toBeCloseTo(6500, 6)
    expect(frameAtOrAfter(6510)).toBeCloseTo(196 * FRAME_MS, 6)
    expect(frameAtOrAfter(0)).toBe(0)
  })
})

describe('picking a clip', () => {
  const reel = doc({ clips: [clip('c1', { durationMs: 3000 }), clip('c2', { durationMs: 3000, transition: { kind: 'fade', durationMs: 500 } }), clip('c3', { durationMs: 3000 })] })

  it('moves the playhead into it, past the transition that brings it in', () => {
    expect(showClipAt(reel, 'c2', 0)).toBeCloseTo(3000, 0)
    expect(showClipAt(reel, 'c3', 0)).toBeCloseTo(5500, 0)
    expect(showClipAt(reel, 'c1', 7000)).toBe(0)
  })

  it('leaves the playhead where the clip is already the picture, and for what is not a clip', () => {
    expect(showClipAt(reel, 'c2', 2800)).toBeNull()
    expect(showClipAt(reel, 'c2', 5499)).toBeNull()
    expect(showClipAt(reel, 'missing', 0)).toBeNull()
  })
})
