import { expect, it } from 'vitest'
import { afterCut, heardEndMs, heardWords, LEVEL_MS, tightParts } from './heard'

/** Loud from `from` to `to` ms, for each pair. */
const sound = (lengthMs: number, ...loud: [number, number][]) => Array.from({ length: lengthMs / LEVEL_MS }, (_, at) => loud.some(([from, to]) => at * LEVEL_MS >= from && at * LEVEL_MS < to) ? 0.2 : 0.001)
const word = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs })

it('starts a word when it is heard, not when the service began to make it', () => {
  // Measured on Gadis: "Pedagang" is timed at 100 ms and heard at 340; the word after it runs on in the same breath.
  const words = heardWords([word('Pedagang', 100, 700), word('di', 712, 800), word('tapi', 1720, 2000)], sound(2400, [340, 1500], [1880, 2100]), 2400)
  expect(words.map(({ startMs }) => startMs)).toEqual([340, 758, 1880])
  expect(words.map(({ endMs }) => endMs)).toEqual([746, 846, 2046])
})

it('keeps the time of a word nothing is heard of, and never leaves the recording', () => {
  const [lost, last] = heardWords([word('hmm', 100, 900), word('ya', 1980, 2100)], sound(2000, [1500, 1600]), 2000)
  expect(lost).toEqual(word('hmm', 146, 946))
  expect(last).toEqual(word('ya', 2000, 2000))
})

it('ends a line at its last sound, not at the silence the service puts behind it', () => {
  // Measured on Ardi, 27 December: about 900 ms of silence after every line, on top of the breath between two scenes.
  expect(heardEndMs(sound(3000, [200, 2100]), 3000)).toBe(2220)
  expect(heardEndMs(sound(3000, [200, 2990]), 3000)).toBe(3000)
  expect(heardEndMs(sound(3000), 3000)).toBe(3000)
})

it('cuts the pauses of a line short, out of the silence only', () => {
  // As Ardi reads two sentences: 0.2 s before the first sound, 0.4 s at a comma, a second after the full stop.
  const levels = sound(5000, [200, 1000], [1400, 2000], [3100, 4000])
  const parts = tightParts(levels, 4120)
  expect(parts).toEqual([{ startMs: 160, endMs: 1072 }, { startMs: 1352, endMs: 2108 }, { startMs: 3028, endMs: 4120 }])
  // The first word starts almost at once, the comma takes 120 ms and the full stop 180.
  expect([200, 1400, 3100].map((ms) => afterCut(parts, ms))).toEqual([40, 960, 1740])
  expect(afterCut(parts, 4120)).toBe(2760)
})

it('leaves a short breath and a silent recording as they are', () => {
  expect(tightParts(sound(2000, [0, 700], [820, 1500]), 1620)).toEqual([{ startMs: 0, endMs: 1620 }])
  expect(tightParts(sound(1000), 1000)).toEqual([{ startMs: 0, endMs: 1000 }])
})
