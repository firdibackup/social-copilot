import 'server-only'
import { getBrandFields, saveContentLanguage, updateBrandKit } from './brand'
import { getConnectedAccountId, isProvisionalAccount } from './connection'
import { saveOnboarding } from './onboarding'
import type { OnboardingAnswers } from './onboarding-options'

/**
 * Ends the wizard, which needs the Instagram login: the login's own brand fill reads the account, and the answers go
 * to that account's kit. False without a real login (none, or only the placeholder account an earlier onboarding made).
 */
export async function finishOnboarding(userId: string, answers: OnboardingAnswers): Promise<boolean> {
  const accountId = await getConnectedAccountId(userId)
  if (!accountId || isProvisionalAccount(accountId)) return false
  await saveOnboarding(userId, answers, true)
  // "Caption post-mu pakai bahasa apa?" is the brand's content language (Brand › Bahasa konten).
  if (answers.captionLanguage) await saveContentLanguage(userId, accountId, answers.captionLanguage)
  // The login's fill reads Instagram only; the answered website is kept for Brand, without overwriting the owner's.
  if (answers.website && !(await getBrandFields(userId, accountId))?.websiteUrl) {
    await updateBrandKit(userId, accountId, { websiteUrl: answers.website })
  }
  return true
}
