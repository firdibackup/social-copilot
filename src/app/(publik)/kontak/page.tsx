import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { ArrowRight, Mail, MapPin, Phone } from 'lucide-react'
import styles from '@/components/landing/landing.module.css'
import { COMPANY, supportMailto } from '@/lib/company'
import { publicPageMetadata, PublicPageIntro } from '../public-page'

const TOPICS = ['bug', 'billing', 'feature', 'partnership'] as const

export const generateMetadata = (): Promise<Metadata> => publicPageMetadata('kontak')

/** How to reach Carousely (COMPANY, as in the footer), an email per topic with its subject filled in, and the guide. */
export default async function ContactPage() {
  const t = await getTranslations('landing.pages.kontak')
  return <>
    <PublicPageIntro page="kontak" />
    <section className={styles.pageBlock} aria-labelledby="topik-title">
      <h2 id="topik-title">{t('topicsTitle')}</h2>
      <ul className={styles.pageGrid}>
        {TOPICS.map((topic) => <li key={topic}><a href={supportMailto(t(`topics.${topic}`))} className={`${styles.pageCard} block hover:border-primary`}><h3>{t(`topics.${topic}`)}</h3><p>{COMPANY.email}</p></a></li>)}
      </ul>
    </section>
    <section className={styles.pageBlock} aria-label={COMPANY.name}>
      <ul className={styles.pageGrid}>
        <li className={styles.pageCard}><h3><Mail size={16} aria-hidden="true" className="mr-2 inline" />{t('email')}</h3><p><a href={supportMailto()} className={styles.guideLink}>{COMPANY.email}</a></p></li>
        <li className={styles.pageCard}><h3><Phone size={16} aria-hidden="true" className="mr-2 inline" />{t('phone')}</h3><p><a href={COMPANY.phoneHref} className={styles.guideLink}>{COMPANY.phone}</a></p></li>
        <li className={styles.pageCard}><h3><MapPin size={16} aria-hidden="true" className="mr-2 inline" />{t('address')}</h3><address className="not-italic"><p>{COMPANY.address.map((line) => <span key={line} className="block">{line}</span>)}</p></address></li>
        <li className={styles.pageCard}><h3>{t('guideTitle')}</h3><p><Link href="/panduan" className={styles.guideLink}>{t('guideLink')} <ArrowRight size={15} aria-hidden="true" /></Link></p></li>
      </ul>
    </section>
  </>
}
