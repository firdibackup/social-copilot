import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { LandingPricing } from '@/components/landing/landing-pricing'
import styles from '@/components/landing/landing.module.css'
import { resolveLocale } from '@/i18n/locale-config'
import { getDisplayedBillingCatalog } from '@/lib/billing-catalog'
import { DEFAULT_CATALOG } from '@/lib/billing-catalog-options'
import { findGuideArticleBySlug, guideHref } from '@/lib/guide'
import { GuideText } from '../../panduan/guide-text'
import { publicPageMetadata, PublicPageIntro } from '../public-page'

export const generateMetadata = (): Promise<Metadata> => publicPageMetadata('harga')

/** The plans from the same component and catalog as the home page, then how AI credits work (the guide article). */
export default async function PricingPage() {
  const [t, cta, locale] = await Promise.all([getTranslations('landing.pages.harga'), getTranslations('landing.cta'), getLocale()])
  const credits = findGuideArticleBySlug(resolveLocale(locale), 'kredit-dan-paket')
  return <>
    <PublicPageIntro page="harga">
      <Link href="/daftar" className={styles.navCta}>{cta('start')} <ArrowUpRight size={16} aria-hidden="true" /></Link>
    </PublicPageIntro>
    <Suspense fallback={<LandingPricing catalog={DEFAULT_CATALOG} />}><Pricing /></Suspense>
    {credits && <section className={styles.pageBlock} aria-labelledby="kredit-title">
      <h2 id="kredit-title">{credits.title}</h2>
      <ol className={styles.pageGrid}>
        {credits.steps.map((step) => <li key={step.title} className={styles.pageCard}><h3>{step.title}</h3><p><GuideText text={step.body} /></p></li>)}
      </ol>
      {credits.tips?.length ? <ul className={styles.pageTips}>{credits.tips.map((tip) => <li key={tip} className={styles.pageCard}><p><GuideText text={tip} /></p></li>)}</ul> : null}
      <p className={styles.faqMore}><Link href={guideHref(credits)}>{t('creditsLink')} <ArrowRight size={16} aria-hidden="true" /></Link></p>
    </section>}
  </>
}

async function Pricing() {
  const catalog = await getDisplayedBillingCatalog().catch(() => DEFAULT_CATALOG)
  return <LandingPricing catalog={catalog} />
}
