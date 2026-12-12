import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { socialMetadata } from '@/lib/seo'
import { LegalDocument } from '../legal-document'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('legal')
  const title = t('terms.title')
  return { title, alternates: { canonical: '/syarat' }, ...(await socialMetadata({ title: `${title} · Carousely`, url: '/syarat' })) }
}

/** Syarat & Ketentuan. Public (PUBLIC_PATHS in proxy.ts). */
export default function SyaratPage() {
  return <LegalDocument doc="terms" />
}
