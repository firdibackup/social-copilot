import { describe, expect, it } from 'vitest'
import collections from '@/content/panduan/koleksi.json'
import {
  findGuideArticleBySlug, guideArticles, guideCollections, guideImage, guideSearchIndex, searchGuide, tourMenu,
} from './guide'
import { APP_TOUR, findTour, inlineParts, pageTourMenu, TOUR_HREF, tourHref, tourSlugs } from './tours'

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
  })

  it('has one tour per article that has a page in the app, the same in both languages', () => {
    for (const slug of tourSlugs()) {
      // Unlisted page tours, each only at its own moment; the bulk plan's is one card about one control.
      const pageTour = ['boost-di-buat', 'konten-massal-desain'].includes(slug) || pageTourMenu('id').some((tour) => tour.slug === slug)
      expect(pageTour || findGuideArticleBySlug('id', slug) !== null, slug).toBe(true)
      const [id, en] = [findTour(slug, 'id'), findTour(slug, 'en')]
      expect(id?.page, slug).toMatch(/^\/[a-z]/)
      expect(id!.steps.length, slug).toBeGreaterThan(slug === 'konten-massal-desain' ? 0 : 1)
      expect(en!.steps.map((s) => [s.target, s.fallback, s.reveal]), slug).toEqual(id!.steps.map((s) => [s.target, s.fallback, s.reveal]))
    }
  })

  it('finds a tour by slug, ?tur=1 as the app tour, and nothing else', () => {
    expect(findTour('1', 'id')?.slug).toBe(APP_TOUR)
    expect(TOUR_HREF).toBe('/kalender?tur=kenali-layar-utama')
    expect(findTour('tidak-ada', 'id')).toBeNull()
    expect(findTour('constructor', 'id')).toBeNull()
    expect(findTour(null, 'id')).toBeNull()
    expect(tourHref('tidak-ada')).toBeNull()
    expect(tourHref('isi-brand-kit')).toBe('/brand?tab=visual&tur=isi-brand-kit')
    expect(tourHref('hubungkan-instagram')).toBe('/pengaturan?tur=hubungkan-instagram')
    const menu = tourMenu('en')
    const articles = guideArticles('en').map((a) => a.slug).filter((slug) => tourSlugs().includes(slug))
    const pages = ['buat-carousel', 'hasil-carousel', 'buat-lanjutan', 'kenali-boost', 'kenali-brand', 'kenali-aset', 'kenali-mimo', 'kenali-kalender', 'kenali-analitik']
    expect(menu.map((m) => m.slug)).toEqual([articles[0], ...pages, ...articles.slice(1)])
    expect(menu[1]).toEqual({ slug: 'buat-carousel', title: 'Get to know the Create page', href: '/buat?baru=1&tur=buat-carousel' })
    expect(menu[0]).toEqual({ slug: APP_TOUR, title: findGuideArticleBySlug('en', APP_TOUR)!.title, href: TOUR_HREF })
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
