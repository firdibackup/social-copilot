'use server'

import { getTranslations, getLocale } from 'next-intl/server'
import { requireUser } from '@/lib/auth'
import { getBrandKit } from '@/lib/brand'
import { getConnectedAccountId } from '@/lib/connection'
import { describeError } from '@/lib/errors'
import { logFunnel } from '@/lib/funnel'
import { getOnboarding, saveOnboarding } from '@/lib/onboarding'
import { finishOnboarding } from '@/lib/onboarding-finish'
import { isOnboardingStep, parseAnswers } from '@/lib/onboarding-options'

export type OnboardingResult = { error: string } | { next: string }

/** Where a user goes after the wizard: straight to making the first free carousel. */
const AFTER_ONBOARDING = '/buat?baru=1'

/**
 * Saves the wizard's answers and the step the user reached, so a closed tab loses nothing and Admin › Onboarding
 * sees where people stop. `complete` ends the wizard, only after the Instagram login.
 */
export async function saveOnboardingAction(input: unknown, complete: unknown, step?: unknown): Promise<OnboardingResult> {
  const t = await getTranslations('onboarding.page')
  const userId = await requireUser()
  const parsed = parseAnswers(input, await getLocale())
  if ('error' in parsed) return parsed
  try {
    if (complete !== true) {
      const reached = isOnboardingStep(step) ? step : undefined
      await saveOnboarding(userId, parsed.answers, false, reached)
      if (reached) await logFunnel(userId, 'onboarding_step', reached)
      return { next: '' }
    }
    // The username is the server's: the client never sends it.
    const { igUsername } = await getOnboarding(userId)
    if (!(await finishOnboarding(userId, { ...parsed.answers, igUsername }))) return { error: t('needsInstagram') }
    await logFunnel(userId, 'onboarding_step', 'done')
    return { next: AFTER_ONBOARDING }
  } catch (error) {
    console.error('[mulai] jawaban gagal disimpan:', describeError(error))
    return { error: t('saveFailed') }
  }
}

/** Whether the brand fill that started when the wizard ended is done, so the last screen can move on. */
export async function brandReadyAction(): Promise<boolean> {
  const userId = await requireUser()
  try {
    const accountId = await getConnectedAccountId(userId)
    if (!accountId) return true
    return (await getBrandKit(userId, accountId)).syncStatus !== 'running'
  } catch {
    return true
  }
}
