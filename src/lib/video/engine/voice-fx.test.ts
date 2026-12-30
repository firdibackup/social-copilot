import { expect, it } from 'vitest'
import { VOICE_EFFECTS } from '../validate'
import { changeVoice } from './voice-fx'

const RATE = 48_000
/** One second of a 220 Hz tone with overtones, the same left and right. */
const voice = () => Float32Array.from({ length: RATE * 2 }, (_, i) => {
  const t = (i >> 1) / RATE
  return 0.2 * Math.sin(2 * Math.PI * 220 * t) + 0.1 * Math.sin(2 * Math.PI * 440 * t) + 0.05 * Math.sin(2 * Math.PI * 1320 * t)
})
const energyAt = (samples: Float32Array, hz: number) => {
  let [re, im] = [0, 0]
  for (let i = 0; i < samples.length; i += 2) {
    const turn = 2 * Math.PI * hz * i / 2 / RATE
    re += samples[i] * Math.cos(turn)
    im += samples[i] * Math.sin(turn)
  }
  return Math.hypot(re, im)
}

it.each(VOICE_EFFECTS)('%s keeps the length, is heard and always sounds the same', (effect) => {
  const [before, after] = [voice(), changeVoice(voice(), effect)]
  expect(after).toHaveLength(before.length)
  expect(after.every((sample) => Number.isFinite(sample) && Math.abs(sample) < 2)).toBe(true)
  expect(Math.sqrt(after.reduce((sum, sample) => sum + sample * sample, 0) / after.length)).toBeGreaterThan(0.01)
  expect(after.some((sample, i) => Math.abs(sample - before[i]) > 0.01)).toBe(true)
  expect(changeVoice(voice(), effect)).toEqual(after)
})

it('makes a low voice low and a high one high', () => {
  const [deep, high] = [changeVoice(voice(), 'deep'), changeVoice(voice(), 'high')]
  const strongest = (samples: Float32Array) => Array.from({ length: 80 }, (_, i) => 100 + i * 5).reduce((best, hz) => energyAt(samples, hz) > energyAt(samples, best) ? hz : best)
  expect(strongest(deep)).toBeLessThan(200)
  expect(strongest(high)).toBeGreaterThan(260)
})
