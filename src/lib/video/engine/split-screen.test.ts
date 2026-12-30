import { expect, it } from 'vitest'
import { newClip, emptyDoc, newOverlay } from '../defaults'
import { creditLines } from '../compose'
import { clipSpans } from '../timeline'
import { parseVideoDoc } from '../validate'
import { splitCount, splitScreen } from './split-screen'

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const photo = (n: number, durationMs: number, extra = {}) => ({ ...newClip({ kind: 'image', assetId: id(n) }, durationMs), id: `c${n}`, ...extra })
const doc = {
  ...emptyDoc(), clips: [photo(1, 2000), photo(2, 3000, { credit: 'Foto: Ani / CC BY 4.0', sourceUrl: 'https://a.id/1' }), photo(3, 2500, { credit: 'Foto: Budi / CC BY 4.0', sourceUrl: 'https://a.id/2' }), photo(4, 1000)],
  overlays: [{ ...newOverlay({ kind: 'image', assetId: id(5) }, 500, 4000), id: 'o5' }],
}

it('plays chosen pictures side by side for as long as the shortest', () => {
  const made = splitScreen(doc, ['c2', 'c3', 'o5'], 'threeV')!
  expect(splitCount(doc, ['c2', 'c3', 'o5'])).toBe(3)
  expect(made.clips.map((clip) => [clip.id, clip.media.kind, clip.durationMs])).toEqual([['c1', 'image', 2000], ['c2', 'color', 2500], ['c4', 'image', 1000]])
  const { startMs } = clipSpans(made)[1]
  expect(made.overlays.map((item) => [item.startMs, item.durationMs, Math.round(item.transform.y * 100)])).toEqual([[startMs, 2500, 17], [startMs, 2500, 50], [startMs, 2500, 83]])
  expect(parseVideoDoc(made)).toBeTruthy()
})

it('keeps every maker named', () => {
  const made = splitScreen(doc, ['c2', 'c3'], 'twoH')!
  expect(creditLines(made).join()).toMatch(/Ani.*Budi.*https/)
  expect(made.texts.map((text) => text.text)).toEqual([expect.stringMatching(/Ani.*Budi/)])
})

it('refuses one picture, or more than the layout holds', () => {
  expect(splitScreen(doc, ['c1'], 'twoV')).toBeNull()
  expect(splitScreen(doc, ['c1', 'c2', 'c3'], 'twoV')).toBeNull()
})
