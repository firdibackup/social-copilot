import { expect, it } from 'vitest'
import type { BrandReference } from './brand-options'
import { captionTitle, withTitles } from './reference-titles'

it('names a post by the first line that has words', () => {
  expect(captionTitle('#kopi\n☕️\n5 tanda kopi susu kemanisan #kopisusu\nGeser')).toBe('5 tanda kopi susu kemanisan')
  expect(captionTitle('☕️\n#kopi')).toBeUndefined()
  expect(captionTitle(null)).toBeUndefined()
  const long = captionTitle('kata '.repeat(40))!
  expect(long.length).toBeLessThanOrEqual(81)
  expect(long.endsWith('kata…')).toBe(true)
})

it('only names posts of the connected account', () => {
  const group = (source: string, permalink: string | null) => ({ id: source, source, permalink }) as BrandReference
  const posts = [{ permalink: 'a', caption: 'Satu' }]
  expect(withTitles([group('instagram', 'a'), group('discovery', 'a'), group('instagram', 'b')], posts).map((item) => item.title)).toEqual(['Satu', undefined, undefined])
})
