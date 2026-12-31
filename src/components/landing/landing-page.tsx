'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import Image from 'next/image'
import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { MotionConfig } from 'framer-motion'
import { ArrowRight, ArrowUpRight, Check, Pause, Play } from 'lucide-react'
import { SiteFooter } from '@/components/site-footer'
import type { TrialOffer } from '@/lib/trial-offer-options'
import styles from './landing.module.css'
import { ContentShowcase } from './homepage-story'
import { OrbitHero } from './orbit-hero'
import { FeatureTour } from './feature-tour'
import { MimoTour } from './mimo-tour'
import { Testimonials } from './testimonials'
import { FaqSection } from './faq-section'
import { LandingHeader } from './landing-header'

const motionQuery = '(prefers-reduced-motion: reduce)'
function subscribeMotion(callback: () => void) {
  const query = matchMedia(motionQuery)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

export function LandingPage({ trial, pricing, blog }: { trial: TrialOffer; pricing: ReactNode; blog?: ReactNode }) {
  const t = useTranslations('landing')
  const reduceMotion = useSyncExternalStore(subscribeMotion, () => matchMedia(motionQuery).matches, () => false)
  const [paused, setPaused] = useState(false)
  const motionEnabled = !reduceMotion && !paused
  return <MotionConfig reducedMotion={motionEnabled ? 'user' : 'always'} transition={motionEnabled ? undefined : { duration: 0 }}><div className={styles.landing}>
    <a href="#main-content" className={styles.skipLink}>{t('nav.skip')}</a>
    <LandingHeader />
    <main id="main-content">
      <OrbitHero paused={paused} reduceMotion={reduceMotion} />
      <FeatureTour motionEnabled={motionEnabled} />
      <ContentShowcase trial={trial} motionEnabled={motionEnabled} />
      <Testimonials motionEnabled={motionEnabled} />
      {pricing}
      {/* The full pricing and FAQ have pages of their own (/harga, /faq); the home page shows a taste and links there. */}
      <p className={styles.pageLink}><Link href="/harga">{t('pages.seePricing')} <ArrowRight size={16} aria-hidden="true" /></Link></p>
      <FaqSection trial={trial} limit={4} more={<Link href="/faq">{t('pages.seeAllFaq')} <ArrowRight size={16} aria-hidden="true" /></Link>} />
      {blog}
      <section className={styles.finalCta} aria-labelledby="cta-title">
        <div className={styles.ctaCopy}>
          <span className={styles.ctaEyebrow}>{t('cta.eyebrow')}</span>
          <h2 id="cta-title">{t('cta.title1')}<br /><span className={styles.ctaAccent}>{t('cta.title2')}</span></h2>
          <p>{t('cta.body')}</p>
          <div className={styles.ctaActions}>
            <Link href="/daftar" className={styles.ctaButton}>{t('cta.start')} <ArrowUpRight size={19} aria-hidden="true" /></Link>
            <span className={styles.ctaNote}><Check size={15} aria-hidden="true" />{t('cta.note', trial)}</span>
          </div>
        </div>
        {/* Three real sample covers, fanned like a fresh batch of posts. Decorative only. */}
        <div className={styles.ctaStack} aria-hidden="true">
          {['03-cafe', '01-beauty-skincare', '11-property'].map(name => <Image key={name} src={`/covers/${name}.webp`} alt="" width={1122} height={1402} sizes="(max-width: 760px) 140px, 220px" unoptimized />)}
          <span className={styles.ctaChip}><Check size={14} strokeWidth={2.6} />{t('cta.chip')}</span>
        </div>
      </section>
    </main>
    <SiteFooter className={styles.footer} extra={<button type="button" className={styles.motionToggle} aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused || reduceMotion ? <Play size={14} /> : <Pause size={14} />}{reduceMotion ? t('footer.reducedMotion') : paused ? t('footer.enableMotion') : t('footer.pauseMotion')}</button>} />
    <MimoTour enabled={motionEnabled} />
  </div></MotionConfig>
}
