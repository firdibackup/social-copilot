import type { MetadataRoute } from 'next'
import { isNonProductionDeployment, PRIVATE_PATHS, siteUrl } from '@/lib/site'

export default function robots(): MetadataRoute.Robots {
  // Staging and previews: nothing to crawl, and no sitemap pointing at a copy of the site.
  if (isNonProductionDeployment()) return { rules: [{ userAgent: '*', disallow: '/' }] }
  const base = siteUrl()
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: [...PRIVATE_PATHS] }],
    sitemap: new URL('/sitemap.xml', base).toString(),
    host: base.origin,
  }
}
