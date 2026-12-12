import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { socialMetadata } from '@/lib/seo'
import { LegalDocument } from '../legal-document'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('legal')
  const title = t('privacy.title')
  return { title, alternates: { canonical: '/privasi' }, ...(await socialMetadata({ title: `${title} · Carousely`, url: '/privasi' })) }
}

/** Kebijakan Privasi; anchors #ketentuan and #hapus-data are linked from the Meta app settings. Public (PUBLIC_PATHS in proxy.ts). */
export default function PrivasiPage() {
  return <LegalDocument doc="privacy" />
}
