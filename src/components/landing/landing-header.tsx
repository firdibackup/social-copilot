'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { ArrowUpRight, Menu, X } from 'lucide-react'
import { CarouselyLogo } from '@/components/brand-mark'
import { LocaleToggle } from '@/components/locale-toggle'
import styles from './landing.module.css'

/**
 * The public site's main pages, in the order that tells search engines which matter most (sitelinks): each is a
 * page of its own, not a #section of the home page.
 */
export const SITE_PAGES = [
  { href: '/fitur', label: 'features' },
  { href: '/harga', label: 'pricing' },
  { href: '/panduan', label: 'guide' },
  { href: '/blog', label: 'blog' },
  { href: '/faq', label: 'faq' },
  { href: '/kontak', label: 'contact' },
] as const

/** The public header (home page, Fitur, Harga, FAQ, Kontak): logo, the main pages, sign-in, and a phone menu. */
export function LandingHeader() {
  const t = useTranslations('landing.nav')
  const site = useTranslations('common.site')
  const pathname = usePathname()
  const [menuOpen, setMenuOpen] = useState(false)
  const links = (onClick?: () => void) => SITE_PAGES.map(({ href, label }) => (
    <Link key={href} href={href} aria-current={pathname === href || pathname.startsWith(`${href}/`) ? 'page' : undefined} onClick={onClick}>{site(label)}</Link>
  ))
  return <header className={styles.header}>
    <Link href="/" aria-label={t('home')}><CarouselyLogo size={34} /></Link>
    <nav className={styles.desktopNav} aria-label={t('main')}>{links()}</nav>
    <div className={styles.headerActions}><LocaleToggle variant="landing" className={styles.desktopLocaleToggle} /><Link href="/masuk" className={styles.loginLink}>{t('login')}</Link><Link href="/daftar" className={styles.navCta}>{t('start')} <ArrowUpRight size={16} /></Link><button type="button" className={styles.menuToggle} aria-label={menuOpen ? t('close') : t('open')} aria-expanded={menuOpen} aria-controls="landing-mobile-menu" onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={22} /> : <Menu size={22} />}</button></div>
    {menuOpen && <nav id="landing-mobile-menu" className={styles.mobileMenu} aria-label={t('mobile')} onKeyDown={(event) => { if (event.key === 'Escape') { setMenuOpen(false); document.querySelector<HTMLButtonElement>(`.${styles.menuToggle}`)?.focus() } }}>{links(() => setMenuOpen(false))}<Link href="/masuk">{t('accountLogin')}</Link><LocaleToggle variant="landing" className={styles.mobileLocaleToggle} /></nav>}
  </header>
}
