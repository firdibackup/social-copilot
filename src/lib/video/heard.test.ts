import { expect, it } from 'vitest'
import { heardEndMs, heardWords, LEVEL_MS } from './heard'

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
