import { getTranslations } from 'next-intl/server'
import { IntlMessages } from '@/i18n/client-messages'
import { Suspense, type ReactNode } from 'react'
import { LoadingState } from '@/components/loading-state'
import { requireAccount } from '@/lib/auth'
import { MimoProvider } from './mimo-provider'

/** Buat's and Brand's texts are large; the cards only use these parts of them (the Desain panel, a script's problems). */
const NAMESPACES = [
  'common', 'mimo', 'editor.acuan', 'editor.referenceRoles', 'editor.scriptOptions',
  'editor.design', 'editor.templates', 'editor.designEditor',
  'brand.referencesPanel', 'brand.shared', 'brand.referenceLabels', 'brand.sources', 'brand.focus',
] as const

export default async function MimoLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('mimo.page')
  return <Suspense fallback={<LoadingState variant="chat" className="h-full" label={t('loading')} />}><AuthenticatedWorkspace>{children}</AuthenticatedWorkspace></Suspense>
}

async function AuthenticatedWorkspace({ children }: { children: ReactNode }) {
  const { userId, accountId } = await requireAccount()
  const scope = `${userId}:${accountId}`
  return <IntlMessages namespaces={NAMESPACES}><MimoProvider key={scope} scope={scope} revision={new Date().getTime()}>{children}</MimoProvider></IntlMessages>
}
