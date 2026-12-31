import { expect, it } from 'vitest'
import { groupOf, newestFirst } from './library'

it('puts a file in one group', () => {
  expect(groupOf({ kind: 'image', origin: 'aset' })).toBe('image')
  expect(groupOf({ kind: 'image', origin: 'ai' })).toBe('ai')
  expect(groupOf({ kind: 'video', origin: 'link' })).toBe('video')
  expect(groupOf({ kind: 'audio', origin: 'upload' })).toBe('audio')
})

it('mixes photos and videos by age, also when Postgres leaves the fraction out', () => {
  const of = (id: string, created_at: string) => ({ id, created_at })
  expect(newestFirst([of('foto baru', '2026-12-31T03:00:00.5+00:00'), of('foto lama', '2026-12-01T03:00:00+00:00')], [of('video', '2026-12-31T03:00:00+00:00')]).map(({ id }) => id))
    .toEqual(['foto baru', 'video', 'foto lama'])
})
