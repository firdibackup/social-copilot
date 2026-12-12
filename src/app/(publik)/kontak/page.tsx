import type { Metadata } from 'next'
import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { ArrowRight, Mail, MapPin, Phone } from 'lucide-react'
import styles from '@/components/landing/landing.module.css'
import { COMPANY, supportMailto } from '@/lib/company'
import { publicPageMetadata, PublicPageIntro } from '../public-page'

export const generateMetadata = (): Promise<Metadata> => publicPageMetadata('kontak')

/** How to reach Carousely (COMPANY, as in the footer) and the guide. */
export default async function ContactPage() {
  const t = await getTranslations('landing.pages.kontak')
  return <>
    <PublicPageIntro page="kontak" />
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
