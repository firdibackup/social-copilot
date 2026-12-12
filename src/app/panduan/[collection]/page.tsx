import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowRight } from 'lucide-react'
import { resolveLocale } from '@/i18n/locale-config'
import { guideCollections, guideHref } from '@/lib/guide'
import { socialMetadata } from '@/lib/seo'

async function findCollection(id: string) {
  const locale = resolveLocale(await getLocale())
  return guideCollections(locale).find((collection) => collection.id === id) ?? null
}

export async function generateMetadata({ params }: PageProps<'/panduan/[collection]'>): Promise<Metadata> {
  const { collection: id } = await params
  const collection = await findCollection(id)
  if (!collection) return {}
  const t = await getTranslations('guide')
  return {
    title: collection.title,
    description: collection.description,
    alternates: { canonical: `/panduan/${id}` },
    ...(await socialMetadata({ title: `${collection.title} · ${t('metaTitle')}`, description: collection.description, url: `/panduan/${id}` })),
  }
}

/** One collection: its articles in order, each with what it gets done. */
export default async function GuideCollectionPage({ params }: PageProps<'/panduan/[collection]'>) {
  const { collection: id } = await params
  const collection = await findCollection(id)
  if (!collection) notFound()
  const t = await getTranslations('guide')
  return (
    <div className="mx-auto max-w-3xl px-4 pt-8 pb-20 sm:px-8 lg:pt-12">
      <nav aria-label="Breadcrumb" className="text-sm text-ink-muted">
        <Link href="/panduan" className="hover:text-ink">{t('nav.home')}</Link>
      </nav>
      <h1 className="mt-3 font-display text-[34px] leading-tight font-extrabold tracking-[-0.03em] sm:text-[44px]">{collection.title}</h1>
      <p className="mt-2 text-[17px] text-ink-muted">{collection.description}</p>
      <ul className="mt-8 space-y-3">
        {collection.articles.map((article) => (
          <li key={article.slug}>
            <Link href={guideHref(article)} className="group flex items-center gap-4 rounded-2xl border border-hairline bg-white p-5 transition-[border-color,box-shadow] hover:border-accent/40 hover:shadow-[0_14px_30px_-22px_rgb(43_33_160/0.5)]">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-ink">{article.title}</span>
                <span className="mt-1 block text-sm leading-relaxed text-ink-muted">{article.summary}</span>
                <span className="mt-2 block text-xs text-ink-soft">
                  {t('article.steps', { count: article.steps.length })}
                  {article.minutes ? ` · ${t('article.minutes', { count: article.minutes })}` : ''}
                </span>
              </span>
              <ArrowRight size={18} aria-hidden="true" className="shrink-0 text-accent transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
