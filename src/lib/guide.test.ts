import { describe, expect, it } from 'vitest'
import collections from '@/content/panduan/koleksi.json'
import {
  findGuideArticleBySlug, guideArticles, guideCollections, guideImage, guideSearchIndex, inlineParts, searchGuide, tourSteps,
} from './guide'

describe('guide content', () => {
  it('has every article in both languages, in a known collection, with related links that exist', () => {
    const id = guideArticles('id')
    const en = guideArticles('en')
    expect(en.map((a) => [a.collection, a.slug, a.steps.length])).toEqual(id.map((a) => [a.collection, a.slug, a.steps.length]))
    const known = new Set(collections.map((c) => c.id))
    for (const article of id) {
      expect(known.has(article.collection)).toBe(true)
      expect(article.steps.length).toBeGreaterThan(0)
      for (const slug of article.related ?? []) expect(findGuideArticleBySlug('id', slug), `${article.slug} → ${slug}`).not.toBeNull()
    }
    expect(tourSteps('en').map((s) => s.target)).toEqual(tourSteps('id').map((s) => s.target))
  })

  it('orders collections as listed and articles by their order', () => {
    const list = guideCollections('id')
    expect(list[0].id).toBe('mulai')
    expect(list[0].articles.map((a) => a.order)).toEqual([...list[0].articles.map((a) => a.order)].sort((a, b) => a - b))
  })
})

describe('inlineParts', () => {
  it('splits **bold** names out of plain text, leaving an unclosed marker as written', () => {
    expect(inlineParts('Klik **Pengaturan** lalu **Hubungkan**.')).toEqual([
      { text: 'Klik ', bold: false }, { text: 'Pengaturan', bold: true }, { text: ' lalu ', bold: false },
      { text: 'Hubungkan', bold: true }, { text: '.', bold: false },
    ])
    expect(inlineParts('a ** b')).toEqual([{ text: 'a ** b', bold: false }])
  })
})

describe('searchGuide', () => {
  const index = guideSearchIndex('id')
  it('finds articles by word prefixes, title matches first, and needs every word', () => {
    expect(searchGuide(index, 'hubungkan instagram')[0].href).toBe('/panduan/instagram/hubungkan-instagram')
    expect(searchGuide(index, 'INSTAGRAM').length).toBeGreaterThan(0)
    expect(searchGuide(index, 'instagram zzzqqq')).toEqual([])
    expect(searchGuide(index, '   ')).toEqual([])
  })
})

describe('guideImage', () => {
  it('uses a synced screenshot only, the English variant for English when there is one', () => {
    expect(guideImage('tidak-ada/9.png', 'id')).toBeNull()
    expect(guideImage(undefined, 'id')).toBeNull()
    const id = guideImage('acuan/1.png', 'id')
    const en = guideImage('acuan/1.png', 'en')
    if (id && en) {
      expect(id.src).toBe('/panduan/acuan/1.webp')
      expect(en.src).toBe('/panduan/acuan/1-en.webp')
    }
  })
})
