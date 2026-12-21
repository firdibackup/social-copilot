import { getTranslations } from 'next-intl/server'
import { Suspense } from 'react'
import { LandingHeader } from '@/components/landing/landing-header'
import styles from '@/components/landing/landing.module.css'
import { SiteFooter } from '@/components/site-footer'
import { WhatsappButton } from '@/components/whatsapp-button'
import { IntlMessages } from '@/i18n/client-messages'

/** The public pages beside the home page (Fitur, Harga, FAQ, Kontak): its header and footer around one page. */
export default async function PublicLayout({ children }: LayoutProps<'/'>) {
  const t = await getTranslations('landing.nav')
  return (
    <IntlMessages namespaces={['common', 'landing']}>
      <div className={styles.landing}>
        <a href="#main-content" className={styles.skipLink}>{t('skip')}</a>
        <LandingHeader />
        <main id="main-content">{children}</main>
        <SiteFooter className={styles.footer} />
      </div>
      <Suspense fallback={null}><WhatsappButton /></Suspense>
    </IntlMessages>
  )
}
