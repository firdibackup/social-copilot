import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowRight } from 'lucide-react'
import { FAQ_KEYS, FaqSection } from '@/components/landing/faq-section'
import { resolveLocale } from '@/i18n/locale-config'
import { findGuideArticleBySlug, guideHref } from '@/lib/guide'
import { publicPageMetadata, PublicPageIntro } from '../public-page'

export const generateMetadata = (): Promise<Metadata> => publicPageMetadata('faq')

/** Every FAQ question, and the only FAQPage structured data on the site (the home page shows a few and links here). */
export default async function FaqPage() {
  const [t, faq, locale] = await Promise.all([getTranslations('landing.pages.faq'), getTranslations('landing.faq'), getLocale()])
  const help = findGuideArticleBySlug(resolveLocale(locale), 'masalah-umum')
  const faqPage = {
    '@type': 'FAQPage',
    mainEntity: FAQ_KEYS.map((key) => ({ '@type': 'Question', name: faq(`${key}Question`), acceptedAnswer: { '@type': 'Answer', text: faq(`${key}Answer`) } })),
  }
  return <>
    <PublicPageIntro page="faq" graph={[faqPage]} />
    <FaqSection more={help && <>{t('moreHelp')} <Link href={guideHref(help)}>{help.title} <ArrowRight size={16} aria-hidden="true" /></Link></>} />
  </>
}
