import { getTranslations } from 'next-intl/server'
import { IntlMessages } from '@/i18n/client-messages'
import type { Metadata } from 'next'
import { Suspense } from 'react'
import { CarouselyLoader } from '@/components/brand-mark'
import { LoadingState } from '@/components/loading-state'
import { Notice } from '@/components/notice'
import { trialLimits } from '@/lib/app-settings'
import { requireUser } from '@/lib/auth'
import { ConfigError, describeError } from '@/lib/errors'
import { getBrandKit } from '@/lib/brand'
import { getConnectedAccountId, getConnection } from '@/lib/connection'
import { getOnboarding } from '@/lib/onboarding'
import type { OnboardingAnswers } from '@/lib/onboarding-options'
import type { SearchParams } from '@/lib/params'
import { Wizard, type WizardExtras } from './wizard'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('onboarding.page')
  return { title: t('title') }
}

/**
 * The onboarding wizard, full screen and outside the (app) group: requireActiveUser sends every user here until it is
 * finished or skipped. The first step is the Instagram login, which cannot be skipped: Carousely reads the account's
 * posts for the brand's strategy, content pillars and design. A user without a paid period starts on the free trial.
 */
export default function MulaiPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <Suspense fallback={<OnboardingLoading />}>
      <WizardLoader searchParams={searchParams} />
    </Suspense>
  )
}

async function OnboardingLoading() {
  const t = await getTranslations('onboarding.page')
  return (
    <div className="fixed inset-0 overflow-y-auto bg-bg px-5 py-10 sm:py-16">
      <div className="mx-auto max-w-lg space-y-10">
        <CarouselyLoader label={t('preparing')} />
        <LoadingState variant="form" label={t('loading')} />
      </div>
    </div>
  )
}

async function WizardLoader({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('onboarding.page')
  const userId = await requireUser()
  let answers: OnboardingAnswers
  let extras: WizardExtras
  try {
    const [saved, connection, accountId, params, limits] = await Promise.all([
      getOnboarding(userId), getConnection(userId), getConnectedAccountId(userId), searchParams, trialLimits(),
    ])
    // A placeholder account from the earlier onboarding is no login: the first step still asks for it.
    const connected = connection && !connection.provisional && accountId ? connection.username : null
    answers = saved
    extras = {
      // The login's brand fill sets the logo from the profile picture, often while the questions are answered.
      avatarUrl: connected && accountId ? (await getBrandKit(userId, accountId)).logoUrl : null,
      // The Instagram login starts on the first step; the callback then returns here.
      connected,
      loginFailed: typeof params.ig_error === 'string',
      trial: { contents: limits.contents + limits.contentsBonus, chats: limits.chatMessages },
    }
  } catch (error) {
    console.error('[mulai] gagal memuat:', describeError(error))
    return (
      <main className="mx-auto max-w-lg px-4 py-16">
        <Notice tone="warning">{error instanceof ConfigError ? t('configurationError', { message: error.message }) : t('databaseError')}</Notice>
      </main>
    )
  }
  return <IntlMessages namespaces={['common', 'onboarding', 'brand.palettes', 'brand.paletteLibrary']}><Wizard initial={answers} extras={extras} /></IntlMessages>
}
