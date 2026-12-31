import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { LandingPage } from '@/components/landing/landing-page'
import { IntlMessages } from '@/i18n/client-messages'
import { Suspense } from 'react'
import { getDisplayedBillingCatalog } from '@/lib/billing-catalog'
import { DEFAULT_CATALOG } from '@/lib/billing-catalog-options'
import { LandingPricing } from '@/components/landing/landing-pricing'
import { organizationNode } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import { getTrialOffer } from '@/lib/trial-offer'
import { LatestPosts } from '@/app/(publik)/blog/blog-ui'
import { WhatsappButton } from '@/components/whatsapp-button'

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale, trial] = await Promise.all([getTranslations('landing.metadata'), getLocale(), getTrialOffer()])
  const image = { url: '/og-image.jpg', width: 1200, height: 630, alt: t('ogAlt') }
  return {
    title: { absolute: t('title') },
    description: t('description', trial),
    alternates: { canonical: '/' },
    openGraph: {
      title: t('title'),
      description: t('socialDescription'),
      url: '/',
      siteName: 'Carousely',
      locale: locale === 'id' ? 'id_ID' : 'en_US',
      type: 'website',
      images: [image],
    },
    twitter: { card: 'summary_large_image', title: t('title'), description: t('socialDescription'), images: [image.url] },
  }
}

/** Structured data mirroring what the page shows: the product and its free trial (the FAQ's FAQPage is on /faq). */
async function StructuredData() {
  const [t, trial] = await Promise.all([getTranslations('landing'), getTrialOffer()])
  const base = siteUrl().origin
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      organizationNode(base),
      { '@type': 'WebSite', '@id': `${base}/#website`, name: 'Carousely', alternateName: ['Carousely Indonesia', 'carousely.ai.id'], url: `${base}/`, publisher: { '@id': `${base}/#org` }, inLanguage: 'id-ID' },
      {
        '@type': 'SoftwareApplication', name: 'Carousely', url: `${base}/`, image: `${base}/og-image.jpg`,
        applicationCategory: 'BusinessApplication', operatingSystem: 'Web', description: t('metadata.description', trial),
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'IDR', description: t('trial.cta') },
        publisher: { '@id': `${base}/#org` },
      },
    ],
  }
  // JSON.stringify can't emit "</script>", but escape "<" anyway so translated copy can never break out of the tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, '\\u003c') }} />
}

export default async function Page() {
  const trial = await getTrialOffer()
  return <><Suspense fallback={null}><StructuredData /></Suspense><IntlMessages namespaces={['common', 'landing']}><LandingPage trial={trial} pricing={<Suspense fallback={<LandingPricing catalog={DEFAULT_CATALOG} />}><Pricing /></Suspense>} blog={<Suspense fallback={null}><HomeBlog /></Suspense>} /></IntlMessages><Suspense fallback={null}><WhatsappButton /></Suspense></>
}

/** The three newest blog articles; the blog is Indonesian only, so the English home page leaves them out. */
async function HomeBlog() {
  return (await getLocale()) === 'id' ? <LatestPosts /> : null
}

async function Pricing() {
  const catalog = await getDisplayedBillingCatalog().catch(() => DEFAULT_CATALOG)
  return <LandingPricing catalog={catalog} />
}
