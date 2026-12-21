import type { Metadata } from 'next'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowRight, Play } from 'lucide-react'
import { MimoMascot } from '@/components/mimo-mascot'
import { TutorialVideo } from '@/components/tutorial-video'
import { resolveLocale } from '@/i18n/locale-config'
import { findGuideArticleBySlug, guideCollections, guideHref, guideSearchIndex } from '@/lib/guide'
import { socialMetadata } from '@/lib/seo'
import { TOUR_HREF } from '@/lib/tours'
import { GuideSearch } from './guide-search'

const HUB_TITLE = { id: 'Panduan Carousely: cara pakai AI carousel Instagram', en: 'Carousely Guide: how to use the AI Instagram carousel maker' }

export async function generateMetadata(): Promise<Metadata> {
  const [locale, t] = await Promise.all([getLocale().then(resolveLocale), getTranslations('guide')])
  const title = HUB_TITLE[locale]
  return {
    title: { absolute: title },
    alternates: { canonical: '/panduan' },
    ...(await socialMetadata({ title, description: t('metaDescription'), url: '/panduan', image: '/og-panduan.jpg' })),
  }
}

export default async function GuideHome() {
  const locale = resolveLocale(await getLocale())
  const t = await getTranslations('guide.home')
  const collections = guideCollections(locale)
  const first = t.raw('first') as { slug: string; title: string; hint: string }[]
  return (
    <div className="bg-[radial-gradient(70%_50%_at_0%_0%,color-mix(in_srgb,var(--color-lavender)_55%,transparent),transparent)] px-4 pt-10 pb-20 sm:px-8 lg:px-16 lg:pt-16">
      <p className="text-xs font-semibold tracking-[0.16em] text-accent uppercase">{t('eyebrow')}</p>
      <h1 className="mt-3 max-w-3xl font-display text-[38px] leading-[1.02] font-extrabold tracking-[-0.03em] text-balance sm:text-[56px]">{t('title')}</h1>
      <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-ink-muted sm:text-lg">{t('lead')}</p>
      <div className="mt-8"><GuideSearch index={guideSearchIndex(locale)} variant="hero" /></div>

      <section aria-labelledby="tutorial-video" className="mt-10 grid items-center gap-5 rounded-3xl border border-hairline bg-white p-4 sm:p-5 lg:grid-cols-[1.5fr_1fr] lg:gap-8">
        <TutorialVideo />
        <div className="px-2 pb-2 lg:px-0 lg:pb-0">
          <p className="text-xs font-semibold tracking-[0.16em] text-accent uppercase">{t('videoEyebrow')}</p>
          <h2 id="tutorial-video" className="mt-2 font-display text-xl font-extrabold tracking-[-0.02em] sm:text-2xl">{t('videoTitle')}</h2>
          <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">{t('videoBody')}</p>
        </div>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <section aria-labelledby="first-steps" className="rounded-3xl border border-hairline bg-white p-6 sm:p-7">
          <h2 id="first-steps" className="font-display text-xl font-extrabold tracking-[-0.02em] sm:text-2xl">{t('firstTitle')}</h2>
          <ol className="mt-5 space-y-2">
            {first.map((step, index) => {
              const article = findGuideArticleBySlug(locale, step.slug)
              const body = (
                <>
                  <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-lavender text-sm font-bold text-accent">{index + 1}</span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">{step.title}</span>
                    <span className="block text-sm text-ink-muted">{step.hint}</span>
                  </span>
                </>
              )
              return (
                <li key={step.slug}>
                  {article
                    ? <Link href={guideHref(article)} className="flex items-start gap-3 rounded-xl p-2 transition-colors hover:bg-zinc-50">{body}</Link>
                    : <div className="flex items-start gap-3 p-2">{body}</div>}
                </li>
              )
            })}
          </ol>
        </section>
        <section aria-labelledby="tour-card" className="relative overflow-hidden rounded-3xl bg-ink p-6 text-white sm:p-7">
          <p className="text-xs font-semibold tracking-[0.16em] text-lavender uppercase">{t('tourEyebrow')}</p>
          <h2 id="tour-card" className="mt-2 font-display text-xl font-extrabold tracking-[-0.02em] sm:text-2xl">{t('tourTitle')}</h2>
          <p className="mt-2 max-w-xs text-[15px] leading-relaxed text-zinc-300">{t('tourBody')}</p>
          <Link href={TOUR_HREF} className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-lavender">
            <Play size={15} aria-hidden="true" className="fill-current" /> {t('tourCta')}
          </Link>
          <MimoMascot size={104} mood="idle" still className="pointer-events-none absolute right-5 bottom-4 max-sm:hidden" />
        </section>
      </div>

      <section aria-labelledby="all-collections" className="mt-14">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 id="all-collections" className="font-display text-2xl font-extrabold tracking-[-0.02em] sm:text-3xl">{t('allTitle')}</h2>
          <p className="text-sm text-ink-muted">{t('allHint')}</p>
        </div>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {collections.map((collection, index) => (
            <li key={collection.id}>
              <Link href={`/panduan/${collection.id}`} className="group flex h-full flex-col rounded-2xl border border-hairline bg-white p-5 transition-[border-color,box-shadow] hover:border-accent/40 hover:shadow-[0_14px_30px_-22px_rgb(43_33_160/0.5)]">
                <span className="text-xs font-bold text-accent tabular-nums">{String(index + 1).padStart(2, '0')}</span>
                <span className="mt-2 font-display text-lg font-extrabold tracking-[-0.015em] text-ink">{collection.title}</span>
                <span className="mt-1 flex-1 text-sm leading-relaxed text-ink-muted">{collection.description}</span>
                <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-accent">
                  {t('articles', { count: collection.articles.length })}
                  <ArrowRight size={14} aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
