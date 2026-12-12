import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowLeft, ArrowRight, Compass, Lightbulb, ListChecks, MessageCircle, Play } from 'lucide-react'
import { resolveLocale } from '@/i18n/locale-config'
import { findGuideArticle, guideArticles, guideCollections, guideHref, guideImage, findGuideArticleBySlug, plainText, type GuideArticle } from '@/lib/guide'
import { organizationNode, socialMetadata } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import { TOUR_HREF, tourHref } from '@/lib/tours'
import { GuideImage } from '../../guide-image'
import { GuideText } from '../../guide-text'

async function load(params: PageProps<'/panduan/[collection]/[slug]'>['params']) {
  const { collection, slug } = await params
  const locale = resolveLocale(await getLocale())
  return { locale, article: findGuideArticle(locale, collection, slug) }
}

export async function generateMetadata({ params }: PageProps<'/panduan/[collection]/[slug]'>): Promise<Metadata> {
  const { article } = await load(params)
  if (!article) return {}
  const description = plainText(article.summary)
  return {
    title: article.title,
    description,
    alternates: { canonical: guideHref(article) },
    // The picture is this folder's opengraph-image.
    ...(await socialMetadata({ title: article.title, description, url: guideHref(article), type: 'article', image: false })),
  }
}

/** Breadcrumb and Article structured data, from what the page shows, with the Organization its author refers to. */
function StructuredData({ article, collection, home }: { article: GuideArticle; collection: { id: string; title: string }; home: string }) {
  const base = siteUrl().origin
  const url = `${base}${guideHref(article)}`
  const graph = {
    '@context': 'https://schema.org',
    '@graph': [
      organizationNode(base),
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: home, item: `${base}/panduan` },
          { '@type': 'ListItem', position: 2, name: collection.title, item: `${base}/panduan/${collection.id}` },
          { '@type': 'ListItem', position: 3, name: article.title },
        ],
      },
      {
        '@type': 'Article',
        headline: article.title,
        description: plainText(article.summary),
        inLanguage: 'id-ID',
        mainEntityOfPage: url,
        image: `${url}/opengraph-image`,
        author: { '@id': `${base}/#org` },
        publisher: { '@id': `${base}/#org` },
      },
    ],
  }
  // Escape "<" so article text can never close the tag.
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(graph).replace(/</g, '\\u003c') }} />
}

/**
 * One article, the same shape every time: what you get, before you start, step 1…N each with a marked screenshot,
 * tips, then where to go next. The steps are anchors (#langkah-N) listed on the right on wide screens.
 */
export default async function GuideArticlePage({ params }: PageProps<'/panduan/[collection]/[slug]'>) {
  const { locale, article } = await load(params)
  if (!article) notFound()
  const [t, site] = await Promise.all([getTranslations('guide'), getTranslations('common.site')])
  const collection = guideCollections(locale).find((item) => item.id === article.collection)!
  const order = guideArticles(locale)
  const at = order.findIndex((item) => item.slug === article.slug)
  const previous = order[at - 1]
  const next = order[at + 1]
  // This article's own tour, on the page where the task is done; none for signing up or troubleshooting.
  const tour = tourHref(article.slug)
  const related = (article.related ?? []).map((slug) => findGuideArticleBySlug(locale, slug)).filter((item) => item !== null)

  return (
    <div className="flex justify-center gap-10 px-4 pt-8 pb-20 sm:px-8 lg:pt-12">
      <StructuredData article={article} collection={collection} home={site('guide')} />
      <article className="w-full max-w-[760px] min-w-0">
        <div className="flex items-start justify-between gap-3">
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 pt-2 text-sm text-ink-muted">
            <Link href="/panduan" className="hover:text-ink">{t('nav.home')}</Link>
            <span aria-hidden="true">/</span>
            <Link href={`/panduan/${collection.id}`} className="hover:text-ink">{collection.title}</Link>
          </nav>
          {tour && (
            <Link href={tour} title={t('article.tourHint')} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-accent/30 bg-lavender/60 px-3 text-sm font-semibold text-accent-deep transition-colors hover:bg-lavender focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <Compass size={17} aria-hidden="true" />
              {t('article.tourButton')}
            </Link>
          )}
        </div>
        <h1 className="mt-3 font-display text-[32px] leading-[1.08] font-extrabold tracking-[-0.03em] text-balance sm:text-[46px]">{article.title}</h1>
        <p className="mt-3 text-[17px] leading-relaxed text-ink-muted sm:text-lg"><GuideText text={article.summary} /></p>
        <p className="mt-4 flex flex-wrap gap-2 text-xs font-medium text-ink-muted">
          <span className="rounded-full bg-zinc-100 px-2.5 py-1">{t('article.steps', { count: article.steps.length })}</span>
          {article.minutes ? <span className="rounded-full bg-zinc-100 px-2.5 py-1">{t('article.minutes', { count: article.minutes })}</span> : null}
        </p>

        {article.before && article.before.length > 0 && (
          <section aria-labelledby="before" className="mt-8 rounded-2xl bg-lavender/70 p-5">
            <h2 id="before" className="flex items-center gap-2 font-semibold text-accent-deep"><ListChecks size={18} aria-hidden="true" /> {t('article.before')}</h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15.5px] leading-relaxed text-ink marker:text-accent">
              {article.before.map((item) => <li key={item}><GuideText text={item} /></li>)}
            </ul>
          </section>
        )}

        <ol className="mt-10 space-y-12">
          {article.steps.map((step, index) => {
            const image = guideImage(step.image, locale)
            return (
              <li key={index} id={`langkah-${index + 1}`} className="scroll-mt-24">
                <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.12em] text-accent uppercase">
                  <span aria-hidden="true" className="flex size-7 items-center justify-center rounded-lg bg-accent text-sm text-white">{index + 1}</span>
                  {t('article.step', { number: index + 1 })}
                </p>
                <h2 className="mt-3 font-display text-[24px] leading-tight font-extrabold tracking-[-0.02em] sm:text-[28px]">{step.title}</h2>
                <p className="mt-2 text-[16.5px] leading-[1.65] text-ink"><GuideText text={step.body} /></p>
                {image && <GuideImage {...image} alt={step.alt ?? step.title} url="carousely.ai.id" />}
              </li>
            )
          })}
        </ol>

        {article.tips && article.tips.length > 0 && (
          <section aria-labelledby="tips" className="mt-12 rounded-2xl bg-mint/45 p-5">
            <h2 id="tips" className="flex items-center gap-2 font-semibold text-mint-ink"><Lightbulb size={18} aria-hidden="true" /> {t('article.tips')}</h2>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[15.5px] leading-relaxed text-ink marker:text-mint-ink">
              {article.tips.map((tip) => <li key={tip}><GuideText text={tip} /></li>)}
            </ul>
          </section>
        )}

        {related.length > 0 && (
          <section aria-labelledby="related" className="mt-10">
            <h2 id="related" className="font-semibold text-ink">{t('article.related')}</h2>
            <ul className="mt-3 space-y-2">
              {related.map((item) => (
                <li key={item.slug}><Link href={guideHref(item)} className="inline-flex items-center gap-1.5 text-accent hover:underline"><ArrowRight size={14} aria-hidden="true" />{item.title}</Link></li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="still-stuck" className="mt-10 flex flex-col gap-4 rounded-3xl bg-ink p-6 text-white sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <h2 id="still-stuck" className="font-display text-xl font-extrabold">{t('article.helpTitle')}</h2>
            <p className="mt-1 text-sm leading-relaxed text-zinc-300">{t('article.helpBody')}</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Link href="/mimo" className="inline-flex h-11 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-semibold hover:bg-white/20"><MessageCircle size={16} aria-hidden="true" />{t('article.askMimo')}</Link>
            <Link href={tour ?? TOUR_HREF} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-ink hover:bg-lavender"><Play size={14} aria-hidden="true" className="fill-current" />{t('article.startTour')}</Link>
          </div>
        </section>

        <nav aria-label={`${t('article.previous')} / ${t('article.next')}`} className="mt-10 grid gap-3 sm:grid-cols-2">
          {previous ? (
            <Link href={guideHref(previous)} className="rounded-2xl border border-hairline p-4 hover:border-accent/40">
              <span className="flex items-center gap-1 text-xs text-ink-muted"><ArrowLeft size={13} aria-hidden="true" />{t('article.previous')}</span>
              <span className="mt-1 block font-semibold text-ink">{previous.title}</span>
            </Link>
          ) : <span />}
          {next && (
            <Link href={guideHref(next)} className="rounded-2xl border border-hairline p-4 text-right hover:border-accent/40">
              <span className="flex items-center justify-end gap-1 text-xs text-ink-muted">{t('article.next')}<ArrowRight size={13} aria-hidden="true" /></span>
              <span className="mt-1 block font-semibold text-ink">{next.title}</span>
            </Link>
          )}
        </nav>
      </article>

      <aside aria-labelledby="on-this-page" className="sticky top-24 hidden h-fit w-[220px] shrink-0 xl:block">
        <p id="on-this-page" className="text-[11px] font-semibold tracking-[0.12em] text-ink-soft uppercase">{t('article.onThisPage')}</p>
        <ol className="mt-3 space-y-1.5 border-l border-hairline text-[13.5px]">
          {article.steps.map((step, index) => (
            <li key={index}>
              <a href={`#langkah-${index + 1}`} className="-ml-px block border-l-2 border-transparent py-0.5 pl-3 leading-snug text-ink-muted hover:border-accent hover:text-ink">
                {index + 1}. {step.title}
              </a>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  )
}
