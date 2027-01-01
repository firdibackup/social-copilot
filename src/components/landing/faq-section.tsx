import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { CircleHelp, Plus } from 'lucide-react'
import type { TrialOffer } from '@/lib/trial-offer-options'
import styles from './landing.module.css'

/** The FAQ's questions, in the order shown: the home page shows the first few, /faq all (and its FAQPage schema). */
export const FAQ_KEYS = ['audience', 'account', 'ai', 'start', 'demo'] as const

/**
 * The FAQ as questions that open on click: all of them on /faq, the first `limit` on the home page with a link to the
 * rest. Works as a server or a client component (it only reads `landing` messages).
 */
export function FaqSection({ trial, limit, title, more }: { trial: TrialOffer; limit?: number; title?: ReactNode; more?: ReactNode }) {
  const t = useTranslations('landing.faq')
  return <section className={styles.faq} id="faq" aria-labelledby="faq-title">
    <div><CircleHelp size={29} />{title ?? <h2 id="faq-title">{t('title')}</h2>}<p>{t('subtitle1')}<br />{t('subtitle2')}</p></div>
    <div className={styles.faqList}>
      {FAQ_KEYS.slice(0, limit).map((key) => <details key={key}><summary>{t(`${key}Question`)}<Plus size={19} /></summary><p>{t(`${key}Answer`, trial)}</p></details>)}
      {more && <p className={styles.faqMore}>{more}</p>}
    </div>
  </section>
}
