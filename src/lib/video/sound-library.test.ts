import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import music from './music-library.json'
import sounds from './sound-library.json'

const perLabel = (kind: string) => Object.values(Object.groupBy(sounds.filter((sound) => sound.kind === kind), (sound) => sound.label)).map((group) => group!.length)

it('holds every sound effect and song once, each with its file and waveform', () => {
  expect(perLabel('sfx').toSorted((a, b) => a - b)).toEqual([8, 8, 9, 9, 11, 11, 15])
  expect(perLabel('music')).toEqual(Array(12).fill(6))
  expect(new Set([...music, ...sounds].map((track) => track.id)).size).toBe(music.length + sounds.length)
  for (const sound of sounds) {
    expect(sound.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(Math.min(sound.bytes, sound.durationMs, sound.waveform.length)).toBeGreaterThan(0)
  }
})

it('leaves the songs an automatic reel chooses from as they were', () => {
  const calm = music.filter((track) => track.calm).map((track) => track.id)
  expect(createHash('sha256').update(calm.join()).digest('hex').slice(0, 12)).toBe('41d39aa4886a')
})
