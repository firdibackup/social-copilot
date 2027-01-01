import type { Metadata } from 'next'
import Link from 'next/link'
import { Suspense } from 'react'
import { getLocale, getTranslations } from 'next-intl/server'
import { ArrowRight, ArrowUpRight, Plus } from 'lucide-react'
import { JsonLd } from '@/components/json-ld'
import landing from '@/components/landing/landing.module.css'
import en from '@/content/fitur/en.json'
import id from '@/content/fitur/id.json'
import { resolveLocale } from '@/i18n/locale-config'
import { livePosts } from '@/lib/blog'
import { findGuideArticleBySlug, guideHref } from '@/lib/guide'
import { breadcrumbNode, organizationNode, socialMetadata } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import styles from './feature-page.module.css'

type FeatureSlug = keyof typeof id
interface FeatureContent {
  /** The whole browser title, brand included. */
  title: string
  description: string
  heading: string
  lead: string
  /** `id`: the topic's anchor, the same in both languages; the feature tour links to it. */
  sections: { id?: string; title: string; body?: string; steps?: string[]; questions?: { question: string; answer: string }[] }[]
}

const CONTENT: Record<'id' | 'en', Record<FeatureSlug, FeatureContent>> = { id, en }

/** Where each page leads: guide articles, blog articles (each linked only while it is live) and the sign-up's `ref`. */
const LINKS: Record<FeatureSlug, { guides: string[]; posts: string[]; ref: string }> = {
  'ai-carousel-instagram': { guides: ['cari-ide-dan-skrip', 'apa-itu-acuan'], posts: ['cara-membuat-carousel-instagram', 'contoh-carousel-instagram'], ref: 'fitur-ai-carousel' },
  'automasi-instagram': { guides: ['balasan-dan-auto-dm', 'jadwalkan-posting'], posts: ['cara-menjadwalkan-postingan-instagram', 'jam-posting-instagram-terbaik'], ref: 'fitur-automasi' },
}

const load = async (slug: FeatureSlug) => {
  const locale = resolveLocale(await getLocale())
  return { locale, content: CONTENT[locale][slug] }
}

export async function featureMetadata(slug: FeatureSlug): Promise<Metadata> {
  const { title, description } = (await load(slug)).content
  const url = `/fitur/${slug}`
  return { title: { absolute: title }, description, alternates: { canonical: url }, ...(await socialMetadata({ title, description, url })) }
}

/** One feature in depth, under /fitur: the intro, a row per topic, then where to read more. */
export async function FeaturePage({ slug }: { slug: FeatureSlug }) {
  const [{ locale, content }, t, cta] = await Promise.all([load(slug), getTranslations('landing.pages'), getTranslations('landing.cta')])
  const { guides, posts, ref } = LINKS[slug]
  const base = siteUrl().origin
  const url = `${base}/fitur/${slug}`
  const signUp = <Link href={`/daftar?ref=${ref}`} className={landing.navCta}>{cta('start')} <ArrowUpRight size={16} aria-hidden="true" /></Link>
  return <>
    <JsonLd graph={[
      organizationNode(base),
      breadcrumbNode(base, [{ name: t('home'), path: '/' }, { name: t('fitur.heading'), path: '/fitur' }, { name: content.heading, path: `/fitur/${slug}` }]),
      {
        '@type': 'WebPage', '@id': `${url}#halaman`, url, name: content.heading, description: content.description, inLanguage: locale === 'en' ? 'en-US' : 'id-ID',
        isPartOf: { '@type': 'WebSite', name: 'Carousely', url: `${base}/` }, publisher: { '@id': `${base}/#org` },
      },
    ]} />
    <nav aria-label={t('breadcrumb')} className={landing.crumbs}>
      <ol><li><Link href="/">{t('home')}</Link></li><li><Link href="/fitur">{t('fitur.heading')}</Link></li><li aria-current="page">{content.heading}</li></ol>
    </nav>
    <header className={landing.pageIntro}>
      <h1>{content.heading}</h1>
      <p>{content.lead}</p>
      {signUp}
    </header>
    <div className={styles.rows}>
      {content.sections.map((section) => <section key={section.title} id={section.id} className={styles.row}>
        <h2>{section.title}</h2>
        <div>
          {section.body && <p>{section.body}</p>}
          {section.steps && <ol className={styles.steps}>{section.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
          {section.questions && <div className={landing.faqList}>{section.questions.map(({ question, answer }) => <details key={question}><summary>{question}<Plus size={19} aria-hidden="true" /></summary><p>{answer}</p></details>)}</div>}
        </div>
      </section>)}
      <div className={styles.row}>
        <div>{signUp}</div>
        <ul className={styles.links}>
          {guides.map((guide) => findGuideArticleBySlug(locale, guide)).map((article) => article && <li key={article.slug}><MoreLink href={guideHref(article)}>{article.title}</MoreLink></li>)}
          <Suspense fallback={null}><PostLinks slugs={posts} /></Suspense>
          <li><MoreLink href="/harga">{t('harga.heading')}</MoreLink></li>
        </ul>
      </div>
    </div>
  </>
}

function MoreLink({ href, children }: { href: string; children: string }) {
  return <Link href={href} className={landing.guideLink}>{children} <ArrowRight size={15} aria-hidden="true" /></Link>
}

/** The blog articles that are live, by their own (always Indonesian) title. Without the blog the page keeps its other links. */
async function PostLinks({ slugs }: { slugs: string[] }) {
  const live = await livePosts().catch(() => [])
  return slugs.map((slug) => live.find((post) => post.slug === slug)).map((post) => post && <li key={post.slug} lang="id"><MoreLink href={`/blog/${post.slug}`}>{post.title}</MoreLink></li>)
}
