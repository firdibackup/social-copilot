import { describe, expect, it } from 'vitest'
import { matchesPack } from './template-search'

describe('matchesPack', () => {
  const title = 'White Brown Elegant Coffee Shop Brand Story Carousel Instagram Post'

  it('finds an English title by its Indonesian word, and by the style name', () => {
    expect(matchesPack(title, 'Elegan Premium', 'kopi')).toBe(true)
    expect(matchesPack(title, 'Elegan Premium', 'elegan kopi')).toBe(true)
    expect(matchesPack(title, 'Elegan Premium', 'Coffee')).toBe(true)
  })

  it('needs every word, and an empty query matches all', () => {
    expect(matchesPack(title, 'Elegan Premium', 'kopi properti')).toBe(false)
    expect(matchesPack(title, 'Elegan Premium', '  ')).toBe(true)
  })
})
