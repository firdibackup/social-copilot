import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { socialMetadata } from '@/lib/seo'
import { LegalDocument } from '../legal-document'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('legal')
  const title = t('refund.title')
  return { title, alternates: { canonical: '/refund' }, ...(await socialMetadata({ title: `${title} · Carousely`, url: '/refund' })) }
}

/** Kebijakan Refund. Public (PUBLIC_PATHS in proxy.ts). */
export default function RefundPage() {
  return <LegalDocument doc="refund" />
}
