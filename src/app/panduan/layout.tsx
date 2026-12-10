import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import { CarouselyLogo } from '@/components/brand-mark'
import { LocaleToggle } from '@/components/locale-toggle'
import { SiteFooter } from '@/components/site-footer'
import { IntlMessages } from '@/i18n/client-messages'
import { resolveLocale } from '@/i18n/locale-config'
import { guideCollections, guideHref, guideSearchIndex } from '@/lib/guide'
import { GuideNav } from './guide-nav'
import { GuideSearch } from './guide-search'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('guide')
  return { title: { default: t('metaTitle'), template: `%s · ${t('metaTitle')}` }, description: t('metaDescription') }
}

/** Panduan: a public help center (PUBLIC in proxy.ts) with the collections on the left and search in the header. */
export default async function GuideLayout({ children }: { children: ReactNode }) {
  const locale = resolveLocale(await getLocale())
  const t = await getTranslations('guide')
  const collections = guideCollections(locale).map((collection) => ({
    id: collection.id,
    title: collection.title,
    articles: collection.articles.map((article) => ({ href: guideHref(article), title: article.title })),
  }))
  return (
    <IntlMessages namespaces={['common', 'shell', 'guide']}>
    <div className="flex min-h-dvh flex-col bg-white text-ink">
      <header className="sticky top-0 z-20 border-b border-hairline bg-white/90 backdrop-blur">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
          <Link href="/panduan" className="flex shrink-0 items-center gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
            <CarouselyLogo size={26} className="max-[420px]:[&>span]:hidden" />
            <span aria-hidden="true" className="hidden h-5 w-px bg-hairline sm:block" />
            <span className="hidden text-sm font-medium text-ink-muted sm:block">{t('header.guide')}</span>
          </Link>
          <div className="mx-auto hidden w-full max-w-lg md:block">
            <GuideSearch index={guideSearchIndex(locale)} variant="header" shortcut />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2 md:ml-0">
            <LocaleToggle variant="app" />
            <Link href="/kalender" className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3 text-sm font-semibold text-white transition-colors hover:bg-accent-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:px-4">
              <span className="hidden sm:inline">{t('header.openApp')}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </header>
      <div className="flex flex-1">
        <GuideNav collections={collections} />
        <main id="main-content" className="min-w-0 flex-1">
          <div className="px-4 pt-4 md:hidden"><GuideSearch index={guideSearchIndex(locale)} variant="header" /></div>
          {children}
        </main>
      </div>
      <SiteFooter width="wide" className="border-t border-hairline bg-paper" />
    </div>
    </IntlMessages>
  )
}
