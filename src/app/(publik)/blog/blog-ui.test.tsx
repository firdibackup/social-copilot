import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { PostSummary } from '@/lib/blog'

const posts: PostSummary[] = []
vi.mock('@/lib/blog', () => ({
  PAGE_SIZE: 12,
  livePosts: async () => posts,
  blogCategories: async () => [{ id: 'c1', slug: 'carousel-instagram', name: 'Carousel Instagram', description: '' }],
}))

const offer = { contents: 2, chats: 5 }
vi.mock('@/lib/trial-offer', () => ({ getTrialOffer: async () => offer }))

const { BlogCta, LatestPosts } = await import('./blog-ui')

const post = (n: number): PostSummary => ({
  id: `p${n}`, slug: `artikel-${n}`, title: `Artikel ${n}`, excerpt: `Ringkasan ${n}`, cover: null, categoryId: 'c1', tags: [],
  status: 'published', publishedAt: new Date(Date.UTC(2026, 11, 12 - n)), modifiedAt: null, updatedAt: new Date(), noindex: false,
  focusKeyword: '', seoTitle: '', metaDescription: '', minutes: n + 4,
})

describe('LatestPosts (home page)', () => {
  beforeEach(() => { posts.length = 0 })

  it('stays hidden until three articles are live', async () => {
    posts.push(post(1), post(2))
    expect(await LatestPosts()).toBeNull()
  })

  it('shows the three newest articles with their category and reading time, and links to /blog', async () => {
    posts.push(post(1), post(2), post(3), post(4))
    const html = renderToStaticMarkup((await LatestPosts())!)
    expect(html.match(/href="\/blog\/artikel-\d"/g)).toEqual(['href="/blog/artikel-1"', 'href="/blog/artikel-2"', 'href="/blog/artikel-3"'])
    expect(html).toContain('href="/blog"')
    expect(html).toContain('Carousel Instagram')
    expect(html).toContain('5 menit baca')
    expect(html).toContain('<h3>Artikel 1</h3>')
  })
})

describe('BlogCta', () => {
  it('states the free carousels from Admin, or no number when unknown', async () => {
    expect(renderToStaticMarkup(await BlogCta({ source: 'blog-index' }))).toContain('2 carousel gratis, tanpa kartu kredit.')
    offer.contents = 0
    expect(renderToStaticMarkup(await BlogCta({ source: 'blog-index' }))).toContain('Coba gratis, tanpa kartu kredit.')
  })
})
