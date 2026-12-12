import { blogCategories, livePosts } from '@/lib/blog'
import { siteUrl } from '@/lib/site'
import { BLOG_COPY } from '../blog-ui'

const xml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/** RSS 2.0 of the 20 newest live articles: title, absolute link, summary (not the full text), date, category (SPEC.md §5). */
export async function GET() {
  const [posts, categories] = await Promise.all([livePosts(), blogCategories()])
  const base = siteUrl().origin
  const names = new Map(categories.map((category) => [category.id, category.name]))
  const items = posts.filter((post) => !post.noindex).slice(0, 20).map((post) => {
    const link = `${base}/blog/${post.slug}`
    const category = post.categoryId ? names.get(post.categoryId) : undefined
    return [
      '<item>',
      `<title>${xml(post.title)}</title>`,
      `<link>${xml(link)}</link>`,
      `<guid isPermaLink="true">${xml(link)}</guid>`,
      `<description>${xml(post.excerpt || post.metaDescription)}</description>`,
      post.publishedAt ? `<pubDate>${post.publishedAt.toUTCString()}</pubDate>` : '',
      category ? `<category>${xml(category)}</category>` : '',
      '</item>',
    ].join('')
  })
  const body = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '<channel>',
    `<title>${xml(BLOG_COPY.name)}</title>`,
    `<link>${base}/blog</link>`,
    `<description>${xml(BLOG_COPY.description)}</description>`,
    '<language>id-ID</language>',
    `<atom:link href="${base}/blog/rss.xml" rel="self" type="application/rss+xml"/>`,
    posts[0]?.publishedAt ? `<lastBuildDate>${posts[0].publishedAt.toUTCString()}</lastBuildDate>` : '',
    ...items,
    '</channel>',
    '</rss>',
  ].join('\n')
  return new Response(body, { headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' } })
}
