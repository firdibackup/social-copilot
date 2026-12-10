import type { MetadataRoute } from 'next'
import { guideArticles, guideHref } from '@/lib/guide'
import { INDEXABLE_PATHS, siteUrl } from '@/lib/site'

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl()
  const pages = INDEXABLE_PATHS.map(path => ({
    url: new URL(path, base).toString(),
    changeFrequency: path === '/' || path === '/panduan' ? 'weekly' as const : 'yearly' as const,
    priority: path === '/' ? 1 : path === '/panduan' ? 0.6 : 0.3,
  }))
  // The Indonesian slugs serve both languages (the language is the visitor's cookie).
  const guide = guideArticles('id').map(article => ({ url: new URL(guideHref(article), base).toString(), changeFrequency: 'monthly' as const, priority: 0.5 }))
  return [...pages, ...guide]
}
