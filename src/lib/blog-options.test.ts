import { describe, expect, it } from 'vitest'
import { parsePostInput, parseWib, postStatus, publishBlockers, publishWarnings, titleTag, toWib, type BlogPostInput } from './blog-options'
import { analyzeDoc } from './blog-render'

const STORAGE = 'https://db.example.id/storage/v1/object/public/blog/'
const ours = (src: string) => src.startsWith(STORAGE)
const cover = {
  src: `${STORAGE}k-1600.webp`, widths: [1600], alt: 'Secangkir kopi di meja kayu', width: 1600, height: 900, bytes: 90_000, kind: 'upload' as const, caption: '', credit: null,
  crops: { og: `${STORAGE}k-og.webp`, wide: `${STORAGE}k-16x9.webp`, standard: `${STORAGE}k-4x3.webp`, square: `${STORAGE}k-1x1.webp` },
}
const words = (count: number) => Array.from({ length: count }, (_, i) => `kata${i}`).join(' ')

function post(overrides: Partial<BlogPostInput> = {}): BlogPostInput {
  return {
    title: 'Cara membuat carousel Instagram untuk UMKM',
    slug: 'cara-membuat-carousel-instagram',
    seoTitle: '',
    metaDescription: 'Panduan cara membuat carousel Instagram yang rapi untuk UMKM: alur slide, hook, dan CTA, lengkap dengan contoh dari Kopi Senja.',
    excerpt: '',
    focusKeyword: 'carousel instagram',
    keywords: [],
    content: { type: 'doc', content: [] },
    cover,
    categoryId: '00000000-0000-4000-8000-000000000001',
    tags: [],
    noindex: false,
    canonicalUrl: '',
    ...overrides,
  }
}

const ids = (checks: { id: string }[]) => checks.map((check) => check.id)

describe('publishBlockers', () => {
  it('lets a complete post through', () => {
    expect(publishBlockers(post(), analyzeDoc(post().content))).toEqual([])
  })

  it('blocks a missing cover alt, an image without alt, a body H1, preview links and an uncredited stock photo', () => {
    const content = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'H1 di isi' }] },
        { type: 'blogImage', attrs: { src: `${STORAGE}a-1600.webp`, alt: '' } },
        { type: 'blogImage', attrs: { src: `${STORAGE}foto-kopi-1600.webp`, alt: 'foto kopi' } },
        { type: 'blogImage', attrs: { src: 'https://images.pexels.com/p/1.jpeg', alt: 'Barista menuang susu', kind: 'stock' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'https://social-copilot-xi.vercel.app/blog' } }] }] },
      ],
    }
    const blocked = publishBlockers(post({ content, cover: { ...cover, alt: 'k' } }), analyzeDoc(content, { storageOrigin: 'https://db.example.id' }))
    expect(ids(blocked)).toEqual(['coverAlt', 'imageAlt', 'bodyH1', 'previewLink', 'stockCredit'])
    expect(blocked.find((check) => check.id === 'imageAlt')?.values).toEqual({ count: 2 })
  })

  it('blocks missing fields, a taken slug and a foreign canonical', () => {
    expect(ids(publishBlockers(post({ title: '', metaDescription: '', categoryId: null, cover: null, canonicalUrl: 'https://evil.example/' }), analyzeDoc(null))))
      .toEqual(['title', 'meta', 'category', 'cover', 'canonical'])
    expect(ids(publishBlockers(post(), analyzeDoc(null), { slugTaken: true }))).toEqual(['slugTaken'])
    expect(ids(publishBlockers(post({ slug: 'Bukan Slug' }), analyzeDoc(null)))).toEqual(['slug'])
  })
})

describe('publishWarnings', () => {
  it('lists the keyword checklist, thin content, links and cannibalization', () => {
    const content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Pengguna naik 37% tahun ini.' }] }] }
    const others = [{ id: 'b', title: 'Carousel lama', slug: 'carousel-lama', seoTitle: '', metaDescription: '', focusKeyword: 'Carousel Instagram' }]
    const warned = publishWarnings(post({ content, slug: 'tips-umkm', metaDescription: 'pendek' }), analyzeDoc(content), others, 'a')
    expect(ids(warned)).toEqual(['metaLength', 'keywordSlug', 'keywordIntro', 'keywordHeading', 'keywordMeta', 'cannibal', 'thin', 'internalLinks', 'guideLink', 'unsourcedNumber'])
    expect(warned.find((check) => check.id === 'cannibal')?.link).toEqual({ title: 'Carousel lama', href: '/blog/carousel-lama' })
  })

  it('warns when the keyword is overused and headings skip a level', () => {
    const text = `carousel instagram ${'carousel instagram '.repeat(20)}${words(600)}`
    const content = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Apa itu carousel instagram' }] },
        { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: 'Detail' }] },
        { type: 'paragraph', content: [{ type: 'text', text }] },
      ],
    }
    const warned = ids(publishWarnings(post({ content }), analyzeDoc(content)))
    expect(warned).toContain('keywordDensity')
    expect(warned).toContain('headingSkip')
    expect(warned).not.toContain('thin')
  })
})

describe('titleTag', () => {
  it('adds the brand only when it fits 60 characters', () => {
    expect(titleTag('', 'Ide konten Instagram untuk UMKM')).toEqual({ absolute: 'Ide konten Instagram untuk UMKM · Carousely' })
    const long = 'Cara membuat carousel Instagram untuk UMKM yang rapi'
    expect(titleTag(long, 'x')).toEqual({ absolute: long })
  })
})

describe('postStatus', () => {
  const now = new Date('2026-12-12T10:00:00Z')
  it('tells drafts, scheduled, live and archived posts apart', () => {
    expect(postStatus('draft', null, now)).toBe('draft')
    expect(postStatus('published', new Date('2026-12-13T00:00:00Z'), now)).toBe('scheduled')
    expect(postStatus('published', new Date('2026-12-12T09:00:00Z'), now)).toBe('published')
    expect(postStatus('archived', new Date('2026-12-12T09:00:00Z'), now)).toBe('archived')
  })
})

describe('parsePostInput', () => {
  it('refuses a cover from outside the blog bucket and trims lists', () => {
    const parsed = parsePostInput({ cover: { ...cover, src: 'https://evil.example/x.webp' }, tags: ['Kopi', 'kopi ', '', 3], keywords: Array(9).fill('a') }, ours)
    expect(parsed.cover).toBeNull()
    expect(parsed.tags).toEqual(['kopi'])
    expect(parsed.keywords).toEqual(['a'])
  })
})

describe('WIB times', () => {
  it('round-trips the editor value', () => {
    const date = parseWib('2026-12-13T09:30')!
    expect(date.toISOString()).toBe('2026-12-13T02:30:00.000Z')
    expect(toWib(date)).toBe('2026-12-13T09:30')
    expect(parseWib('besok')).toBeNull()
  })
})
