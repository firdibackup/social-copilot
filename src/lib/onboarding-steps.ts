/** Which steps of the onboarding wizard a user walks. Shared by /mulai and its tests. */
import type { OnboardingAnswers } from './onboarding-options'

/** The one-tap questions, asked after the Instagram login. */
export const QUESTION_STEPS = ['goal', 'website', 'language', 'style', 'look', 'posts', 'frequency', 'handler', 'skill', 'referral'] as const

/** A step the wizard shows; 'confirm', 'brand' and 'logo' are only in older users' saved progress. */
export type WizardStep = 'instagram' | (typeof QUESTION_STEPS)[number] | 'done'

/**
 * The steps this user walks. The Instagram login comes first and cannot be skipped (the owner's decision of
 * 2026-12-19): Carousely reads the account's posts for the strategy, the content pillars and the design. The login
 * leaves the page and returns to it, so after it only the questions are left.
 */
export function stepsFor(connected: boolean): WizardStep[] {
  return connected ? [...QUESTION_STEPS, 'done'] : ['instagram', ...QUESTION_STEPS, 'done']
}

/**
 * Whether a step has what it needs to move on. Website may be skipped, and so may Look (colours and fonts come from
 * Instagram and the design style without an answer); Instagram is passed by logging in only.
 */
export function isAnswered(step: WizardStep, answers: OnboardingAnswers): boolean {
  switch (step) {
    case 'instagram': return false
    case 'goal': return answers.goal !== ''
    case 'language': return answers.captionLanguage !== ''
    case 'style': return answers.designStyle !== ''
    case 'posts': return answers.postsPerWeek > 0
    case 'frequency': return answers.postsLastMonth !== ''
    case 'handler': return answers.handler !== ''
    case 'skill': return answers.skillLevel !== ''
    case 'referral': return answers.referralSource.trim() !== ''
    default: return true
  }
}

/** A returning user continues at the first step they have not done: without the login, that is the login. */
export function firstOpenStep(answers: OnboardingAnswers, connected: boolean): WizardStep {
  if (!connected) return 'instagram'
  return QUESTION_STEPS.find((step) => step !== 'website' && !isAnswered(step, answers)) ?? 'referral'
}
