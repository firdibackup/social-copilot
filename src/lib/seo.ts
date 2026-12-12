import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { COMPANY } from './company'

/** The home page's link picture, the default for every page without one of its own. */
export const DEFAULT_OG_IMAGE = '/og-image.jpg'

/**
 * A page's link preview (WhatsApp, Facebook, LinkedIn, X). Next replaces a parent's whole openGraph object, so each
 * page that sets its own title passes it all here; `image` false leaves the picture to an opengraph-image file.
 */
export async function socialMetadata({ title, description, url, type = 'website', image = DEFAULT_OG_IMAGE }: {
  title: string
  description?: string
  url: string
  type?: 'website' | 'article'
  image?: string | false
}): Promise<Pick<Metadata, 'openGraph' | 'twitter'>> {
  const [t, locale] = await Promise.all([getTranslations('landing.metadata'), getLocale()])
  const images = image ? [{ url: image, width: 1200, height: 630, alt: image === DEFAULT_OG_IMAGE ? t('ogAlt') : title }] : undefined
  return {
    openGraph: { type, siteName: 'Carousely', locale: locale === 'en' ? 'en_US' : 'id_ID', title, description, url, ...(images && { images }) },
    twitter: { card: 'summary_large_image', title, description, ...(images && { images: images.map((item) => item.url) }) },
  }
}

/** Carousely as a schema.org Organization: on every page whose structured data names it (author, publisher). */
export const organizationNode = (base: string) =>
  ({ '@type': 'Organization', '@id': `${base}/#org`, name: 'Carousely', url: `${base}/`, logo: `${base}/brand/carousely-mark.webp`, sameAs: [COMPANY.instagram] })

/** A page's breadcrumb (Beranda › Harga) as a schema.org BreadcrumbList; the last item is the page itself. */
export const breadcrumbNode = (base: string, items: { name: string; path: string }[]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: `${base}${item.path}` })),
})
