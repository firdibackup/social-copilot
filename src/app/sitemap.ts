import type { MetadataRoute } from 'next'
import { guideArticles, guideCollections, guideHref } from '@/lib/guide'
import { INDEXABLE_PATHS, siteUrl } from '@/lib/site'

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl()
  // The site's main pages (the header's links, sitelinks candidates) rank under the home page; the legal ones last.
  const main = new Set<string>(['/fitur', '/harga', '/panduan', '/faq', '/kontak'])
  const pages = INDEXABLE_PATHS.map(path => ({
    url: new URL(path, base).toString(),
    changeFrequency: path === '/' || path === '/panduan' ? 'weekly' as const : main.has(path) ? 'monthly' as const : 'yearly' as const,
    priority: path === '/' ? 1 : main.has(path) ? 0.6 : 0.3,
  }))
  // The Indonesian slugs serve both languages (the language is the visitor's cookie). No lastModified: the content
  // carries no honest edit date (a build date would claim every page changed on every deploy).
  const collections = guideCollections('id').map(collection => ({ url: new URL(`/panduan/${collection.id}`, base).toString(), changeFrequency: 'monthly' as const, priority: 0.4 }))
  const guide = guideArticles('id').map(article => ({ url: new URL(guideHref(article), base).toString(), changeFrequency: 'monthly' as const, priority: 0.5 }))
  return [...pages, ...collections, ...guide]
}
