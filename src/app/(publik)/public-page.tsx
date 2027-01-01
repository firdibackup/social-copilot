import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import type { ReactNode } from 'react'
import { JsonLd } from '@/components/json-ld'
import styles from '@/components/landing/landing.module.css'
import { breadcrumbNode, socialMetadata } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import { getTrialOffer } from '@/lib/trial-offer'

export type PublicPageKey = 'fitur' | 'harga' | 'faq' | 'kontak' | 'tentang'

/** A public page's title, description, canonical and link preview, from landing.pages.<page>. */
export async function publicPageMetadata(page: PublicPageKey): Promise<Metadata> {
  const [t, trial] = await Promise.all([getTranslations(`landing.pages.${page}`), getTrialOffer()])
  const [title, description, url] = [t('title'), t('description', trial), `/${page}`]
  return { title, description, alternates: { canonical: url }, ...(await socialMetadata({ title, description, url })) }
}

/**
 * The top of a public page: the breadcrumb (shown, and as BreadcrumbList with any other structured data), its one
 * H1, and the lead paragraph. `lead` false leaves the paragraph to the page.
 */
export async function PublicPageIntro({ page, graph = [], lead, children }: { page: PublicPageKey; graph?: object[]; lead?: ReactNode; children?: ReactNode }) {
  const [t, pages, trial] = await Promise.all([getTranslations(`landing.pages.${page}`), getTranslations('landing.pages'), getTrialOffer()])
  const base = siteUrl().origin
  return <>
    <JsonLd graph={[breadcrumbNode(base, [{ name: pages('home'), path: '/' }, { name: t('heading'), path: `/${page}` }]), ...graph]} />
    <nav aria-label={pages('breadcrumb')} className={styles.crumbs}>
      <ol><li><Link href="/">{pages('home')}</Link></li><li aria-current="page">{t('heading')}</li></ol>
    </nav>
    <header className={styles.pageIntro}>
      <h1>{t('heading')}</h1>
      <p>{lead ?? t('description', trial)}</p>
      {children}
    </header>
  </>
}
