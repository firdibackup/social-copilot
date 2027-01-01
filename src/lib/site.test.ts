import { describe, expect, it, vi } from 'vitest'
import robots from '@/app/robots'
import sitemap from '@/app/sitemap'

const live = (slug: string, categoryId: string | null, extra: object = {}) => ({
  id: slug, slug, title: slug, excerpt: '', cover: null, categoryId, tags: [], status: 'published', noindex: false, focusKeyword: '', seoTitle: '', metaDescription: '',
  publishedAt: new Date('2026-12-10T02:00:00Z'), modifiedAt: new Date('2026-12-11T02:00:00Z'), updatedAt: new Date('2026-12-11T02:00:00Z'), ...extra,
})

// The sitemap renders per request; outside one, connection() has nothing to wait for.
vi.mock('next/server', () => ({ connection: async () => {} }))

vi.mock('@/lib/blog', () => ({
  // livePosts already leaves out drafts, scheduled and archived posts (the query); noindex ones are left to the sitemap.
  livePosts: async () => [
    live('cara-membuat-carousel-instagram', 'cat-a', { cover: { src: 'https://db.example/storage/v1/object/public/blog/c-1600.webp' } }),
    live('artikel-noindex', 'cat-b', { noindex: true }),
  ],
  blogCategories: async () => [
    { id: 'cat-a', slug: 'carousel-instagram', name: 'Carousel', description: '' },
    { id: 'cat-b', slug: 'kosong', name: 'Kosong', description: '' },
  ],
}))

describe('robots and sitemap', () => {
  it('lists only public pages and keeps the app out of search', async () => {
    process.env.APP_URL = 'https://carousely.example'
    const entries = await sitemap()
    const urls = entries.map(entry => entry.url)
    expect(urls.filter(url => !url.includes('/panduan/') && !url.includes('/blog/'))).toEqual([
      'https://carousely.example/', 'https://carousely.example/fitur',
      'https://carousely.example/fitur/ai-carousel-instagram', 'https://carousely.example/fitur/automasi-instagram', 'https://carousely.example/harga',
      'https://carousely.example/panduan', 'https://carousely.example/blog', 'https://carousely.example/faq', 'https://carousely.example/kontak', 'https://carousely.example/tentang',
      'https://carousely.example/privasi', 'https://carousely.example/syarat', 'https://carousely.example/refund',
      'https://carousely.example/hapus-data',
    ])
    // Every guide article, once.
    expect(urls.filter(url => url.includes('/panduan/'))).toHaveLength(new Set(urls.filter(url => !url.includes('/blog/'))).size - 14)
    expect(urls).toContain('https://carousely.example/panduan/instagram/hubungkan-instagram')
    // All 13 collection pages too, each linking its articles.
    expect(urls.filter(url => /\/panduan\/[^/]+$/.test(url))).toHaveLength(13)
    expect(urls).toContain('https://carousely.example/panduan/brand')
    // No made-up dates: the static content has no honest edit date.
    expect(entries.filter(entry => !entry.url.includes('/blog/')).every(entry => entry.lastModified === undefined)).toBe(true)
    const { rules, sitemap: map } = robots()
    expect(map).toBe('https://carousely.example/sitemap.xml')
    const disallow = (Array.isArray(rules) ? rules[0] : rules).disallow
    expect(disallow).toEqual(expect.arrayContaining(['/api/', '/kalender', '/mulai', '/langganan']))
  })

  it('keeps staging and preview deployments out of search entirely', () => {
    const before = process.env.VERCEL_ENV
    try {
      for (const env of ['preview', 'staging']) {
        process.env.VERCEL_ENV = env
        const { rules, sitemap: map } = robots()
        expect(map, env).toBeUndefined()
        expect(Array.isArray(rules) ? rules : [rules], env).toEqual([{ userAgent: '*', disallow: '/' }])
      }
      process.env.VERCEL_ENV = 'production'
      const { rules } = robots()
      expect((Array.isArray(rules) ? rules[0] : rules).disallow).toEqual(expect.arrayContaining(['/buat', '/boost', '/ide']))
    } finally {
      if (before === undefined) delete process.env.VERCEL_ENV
      else process.env.VERCEL_ENV = before
    }
  })

  it('lists live indexable articles with their content date and only the categories that have one', async () => {
    process.env.APP_URL = 'https://carousely.example'
    const blog = (await sitemap()).filter(entry => entry.url.includes('/blog/'))
    expect(blog).toEqual([
      {
        url: 'https://carousely.example/blog/cara-membuat-carousel-instagram',
        lastModified: new Date('2026-12-11T02:00:00Z'),
        images: ['https://db.example/storage/v1/object/public/blog/c-1600.webp'],
      },
      { url: 'https://carousely.example/blog/kategori/carousel-instagram', lastModified: new Date('2026-12-11T02:00:00Z') },
    ])
  })
})
