import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { FeaturesShowcase } from '@/components/landing/features-showcase'
import type { Stop } from '@/components/landing/feature-tour'
import { resolveLocale } from '@/i18n/locale-config'
import { findGuideArticleBySlug, guideHref } from '@/lib/guide'
import { publicPageMetadata, PublicPageIntro } from '../public-page'

/** Each feature of the tour and the guide article that shows how to use it. */
const FEATURE_GUIDES: Record<Stop, string> = {
  chat: 'ngobrol-dengan-mimo',
  schedule: 'jadwalkan-posting',
  design: 'cari-ide-dan-skrip',
  autodm: 'balasan-dan-auto-dm',
  analytics: 'baca-analitik-instagram',
}

export const generateMetadata = (): Promise<Metadata> => publicPageMetadata('fitur')

export default async function FeaturesPage() {
  const [t, locale] = await Promise.all([getTranslations('landing.pages.fitur'), getLocale()])
  const hrefs = Object.fromEntries(Object.entries(FEATURE_GUIDES).map(([stop, slug]) => {
    const article = findGuideArticleBySlug(resolveLocale(locale), slug)
    return [stop, article ? guideHref(article) : '/panduan']
  })) as Record<Stop, string>
  return <>
    <PublicPageIntro page="fitur" />
    <FeaturesShowcase guides={{ label: t('guideLink'), hrefs }} />
  </>
}
