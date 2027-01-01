import type { Metadata } from 'next'
import { getLocale, getTranslations } from 'next-intl/server'
import { COMPANY, supportMailto } from '@/lib/company'
import { organizationNode } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import { BLOG_COPY } from '../blog/blog-ui'
import { publicPageMetadata, PublicPageIntro } from '../public-page'
import styles from './about.module.css'

/** The title already names Carousely, so it goes without the site's "· Carousely". */
export async function generateMetadata(): Promise<Metadata> {
  const [metadata, t] = await Promise.all([publicPageMetadata('tentang'), getTranslations('landing.pages.tentang')])
  return { ...metadata, title: { absolute: t('title') } }
}

/** What Carousely is, who signs its blog, and which similar names are not ours. Contact details as on the legal pages. */
export default async function AboutPage() {
  const [t, locale] = await Promise.all([getTranslations('landing.pages.tentang'), getLocale()])
  const base = siteUrl().origin
  const url = `${base}/tentang`
  const about = {
    '@type': 'AboutPage', '@id': `${url}#halaman`, url, name: t('heading'), description: t('description'),
    inLanguage: locale === 'en' ? 'en-US' : 'id-ID', mainEntity: { '@id': `${base}/#org` },
  }
  return <>
    <PublicPageIntro page="tentang" lead={t('lead')} graph={[organizationNode(base), about]} />
    <div className={styles.rows}>
      <section>
        <h2>{t('doesTitle')}</h2>
        <ul>{(['does1', 'does2', 'does3', 'does4'] as const).map((key) => <li key={key}>{t(key)}</li>)}</ul>
      </section>
      <section>
        <h2>{t('blogTitle')}</h2>
        <p>{t.rich('blogText', { name: BLOG_COPY.authorName, a: (chunks) => <a href={BLOG_COPY.authorUrl} rel="author noopener" target="_blank">{chunks}</a> })}</p>
      </section>
      <section>
        <h2>{t('namesTitle')}</h2>
        <p>{t('namesText')}</p>
      </section>
      <section>
        <h2>{t('contactTitle')}</h2>
        <ul>
          <li><a href={supportMailto()}>{COMPANY.email}</a></li>
          <li><a href={COMPANY.phoneHref}>{COMPANY.phone}</a></li>
        </ul>
      </section>
    </div>
  </>
}
