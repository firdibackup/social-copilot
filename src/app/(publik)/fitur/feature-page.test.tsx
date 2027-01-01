import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTranslator } from 'next-intl'
import { prerender } from 'react-dom/static'
import en from '@/content/fitur/en.json'
import id from '@/content/fitur/id.json'
import enLanding from '../../../../messages/en/landing.json'
import idLanding from '../../../../messages/id/landing.json'
import { FeaturePage, featureMetadata } from './feature-page'

const state = vi.hoisted(() => ({ locale: 'id' as 'id' | 'en', posts: vi.fn() }))
vi.mock('next-intl/server', () => ({
  getLocale: async () => state.locale,
  getTranslations: async (namespace: string) => createTranslator({ locale: state.locale, messages: { landing: state.locale === 'en' ? enLanding : idLanding }, namespace: namespace as 'landing' }),
}))
vi.mock('@/lib/blog', () => ({ livePosts: state.posts }))
vi.mock('@/lib/seo', async (original) => ({ ...await original<typeof import('@/lib/seo')>(), socialMetadata: async () => ({}) }))

const SLUGS = ['ai-carousel-instagram', 'automasi-instagram'] as const
const post = (slug: string) => ({ slug, title: `Judul ${slug}` })
async function render(slug: typeof SLUGS[number]) {
  const { prelude } = await prerender(<FeaturePage slug={slug} />)
  return new Response(prelude).text()
}
const hrefs = (html: string) => [...html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(([, href]) => href)

beforeEach(() => {
  state.locale = 'id'
  state.posts.mockResolvedValue([])
})

describe('feature pages', () => {
  it.each(SLUGS)('%s: one h1, the exact title, its own canonical and its structured data', async (slug) => {
    for (const [locale, content] of [['id', id], ['en', en]] as const) {
      state.locale = locale
      const html = await render(slug)
      expect(html.match(/<h1\b[^>]*>[^<]*<\/h1>/g)).toEqual([`<h1>${content[slug].heading}</h1>`])
      expect(html.match(/<h2\b/g)).toHaveLength(content[slug].sections.length)
      expect(await featureMetadata(slug)).toMatchObject({
        title: { absolute: content[slug].title }, description: content[slug].description, alternates: { canonical: `/fitur/${slug}` },
      })
      const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1])['@graph'] as { '@type': string; url?: string }[]
      expect(graph.map((node) => node['@type'])).toEqual(expect.arrayContaining(['BreadcrumbList', 'WebPage']))
      expect(graph.find((node) => node['@type'] === 'WebPage')?.url).toMatch(new RegExp(`/fitur/${slug}$`))
    }
  })

  it.each([['ai-carousel-instagram', 'desain'], ['automasi-instagram', 'auto-dm']] as const)('%s: the topic the feature tour links to has the anchor #%s in both languages', async (slug, anchor) => {
    for (const [locale, content] of [['id', id], ['en', en]] as const) {
      state.locale = locale
      const title = content[slug].sections[1].title
      expect(await render(slug)).toMatch(new RegExp(`<section id="${anchor}"[^>]*><h2>${title}</h2>`))
    }
  })

  it('links the guides, prices, its own sign-up link, and a blog article only once it is live', async () => {
    state.posts.mockResolvedValue([post('cara-membuat-carousel-instagram'), post('artikel-lain')])
    const links = hrefs(await render('ai-carousel-instagram'))
    expect(links).toEqual(expect.arrayContaining(['/panduan/buat-konten/cari-ide-dan-skrip', '/panduan/acuan/apa-itu-acuan', '/blog/cara-membuat-carousel-instagram', '/harga', '/daftar?ref=fitur-ai-carousel']))
    expect(links).not.toContain('/blog/contoh-carousel-instagram')
    expect(links).not.toContain('/blog/artikel-lain')

    state.posts.mockResolvedValue([post('contoh-carousel-instagram')])
    expect(hrefs(await render('ai-carousel-instagram'))).toContain('/blog/contoh-carousel-instagram')
  })

  it('keeps its other links when the blog cannot be read', async () => {
    state.posts.mockRejectedValue(new Error('down'))
    const links = hrefs(await render('automasi-instagram'))
    expect(links).toEqual(expect.arrayContaining(['/panduan/balasan/balasan-dan-auto-dm', '/panduan/jadwal/jadwalkan-posting', '/harga', '/daftar?ref=fitur-automasi']))
    expect(links.filter((href) => href.startsWith('/blog/'))).toEqual([])
  })
})
