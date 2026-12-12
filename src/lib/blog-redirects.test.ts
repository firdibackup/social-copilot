import { describe, expect, it } from 'vitest'
import { buildIndex, routeFor } from './blog-redirects'

const now = new Date('2026-12-12T10:00:00Z').getTime()
const post = (slug: string, status: string, extra: { published_at?: string | null; archive_redirect?: string | null; category_id?: string | null } = {}) =>
  ({ slug, status, published_at: '2026-12-10T00:00:00Z', archive_redirect: null, category_id: null, ...extra })

describe('blog routes', () => {
  const index = buildIndex(
    [
      post('judul-ketiga', 'published', { category_id: 'a' }),
      post('nanti', 'published', { published_at: '2026-12-20T00:00:00Z', category_id: 'b' }),
      post('pindah', 'archived', { archive_redirect: '/blog' }),
      post('hapus', 'archived'),
    ],
    [
      { slug: 'judul-pertama', blog_posts: post('judul-ketiga', 'published') },
      { slug: 'judul-kedua', blog_posts: post('judul-ketiga', 'published') },
      { slug: 'lama-terjadwal', blog_posts: post('nanti', 'published', { published_at: '2026-12-20T00:00:00Z' }) },
      { slug: 'lama-arsip', blog_posts: post('hapus', 'archived') },
    ],
    [{ id: 'a', slug: 'carousel' }, { id: 'b', slug: 'jadwal' }, { id: 'c', slug: 'kosong' }],
    now,
  )

  it('renders live articles, categories with a live article and list pages in range', () => {
    for (const path of ['/blog', '/blog/rss.xml', '/blog/judul-ketiga', '/blog/kategori/carousel', '/blog/halaman/1']) expect(routeFor(path, index), path).toEqual({ status: 200 })
  })

  it('sends every old slug straight to the current URL, never through another old one', () => {
    expect(routeFor('/blog/judul-pertama', index)).toEqual({ status: 301, to: '/blog/judul-ketiga' })
    expect(routeFor('/blog/judul-kedua', index)).toEqual({ status: 301, to: '/blog/judul-ketiga' })
  })

  it('answers an archived post with its replacement or 410', () => {
    expect(routeFor('/blog/pindah', index)).toEqual({ status: 301, to: '/blog' })
    expect(routeFor('/blog/hapus', index)).toEqual({ status: 410 })
    expect(routeFor('/blog/lama-arsip', index)).toEqual({ status: 410 })
  })

  it('gives drafts, scheduled posts, empty categories, pages past the end and unknown paths a real 404', () => {
    for (const path of ['/blog/nanti', '/blog/lama-terjadwal', '/blog/acak', '/blog/kategori/jadwal', '/blog/kategori/kosong', '/blog/halaman/2', '/blog/a/b', '/blog/Huruf-Besar']) {
      expect(routeFor(path, index), path).toEqual({ status: 404 })
    }
  })
})
