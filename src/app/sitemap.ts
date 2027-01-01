import type { MetadataRoute } from 'next'
import { connection } from 'next/server'
import { blogCategories, livePosts } from '@/lib/blog'
import { guideArticles, guideCollections, guideHref } from '@/lib/guide'
import { INDEXABLE_PATHS, siteUrl } from '@/lib/site'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Rendered per request: the build-time copy was never revalidated on Vercel, so published posts stayed out. The
  // blog reads are still cached (cacheLife minutes, tag 'blog'), so a publish, unpublish or archive shows here at once
  // (updateTag) or within minutes.
  await connection()
  const base = siteUrl()
  // The site's main pages (the header's links, sitelinks candidates) rank under the home page; the legal ones last.
  const main = new Set<string>(['/fitur', '/fitur/ai-carousel-instagram', '/fitur/automasi-instagram', '/harga', '/panduan', '/blog', '/faq', '/kontak', '/tentang'])
  const pages = INDEXABLE_PATHS.map(path => ({
    url: new URL(path, base).toString(),
    changeFrequency: path === '/' || path === '/panduan' ? 'weekly' as const : main.has(path) ? 'monthly' as const : 'yearly' as const,
    priority: path === '/' ? 1 : main.has(path) ? 0.6 : 0.3,
  }))
  // The Indonesian slugs serve both languages (the language is the visitor's cookie). No lastModified: the content
  // carries no honest edit date (a build date would claim every page changed on every deploy).
  const collections = guideCollections('id').map(collection => ({ url: new URL(`/panduan/${collection.id}`, base).toString(), changeFrequency: 'monthly' as const, priority: 0.4 }))
  const guide = guideArticles('id').map(article => ({ url: new URL(guideHref(article), base).toString(), changeFrequency: 'monthly' as const, priority: 0.5 }))
  return [...pages, ...collections, ...guide, ...(await blogEntries(base))]
}

/**
 * Live, indexable articles with their real content date, and the categories that have one (SPEC.md §5); no
 * changefreq or priority, which Google ignores. Drafts, scheduled, archived and noindex posts never appear.
 */
async function blogEntries(base: URL): Promise<MetadataRoute.Sitemap> {
  const [posts, categories] = await Promise.all([livePosts(), blogCategories()])
  const listed = posts.filter((post) => !post.noindex)
  const articles = listed.map((post) => ({
    url: new URL(`/blog/${post.slug}`, base).toString(),
    lastModified: post.modifiedAt ?? post.publishedAt ?? undefined,
    ...(post.cover ? { images: [post.cover.src] } : {}),
  }))
  const sections = categories.flatMap((category) => {
    const newest = listed.find((post) => post.categoryId === category.id)
    return newest ? [{ url: new URL(`/blog/kategori/${category.slug}`, base).toString(), lastModified: newest.modifiedAt ?? newest.publishedAt ?? undefined }] : []
  })
  return [...articles, ...sections]
}
