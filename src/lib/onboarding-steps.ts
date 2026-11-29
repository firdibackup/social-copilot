/** Which steps of the onboarding wizard a user walks, and where they go next. Shared by /mulai and its tests. */
import type { OnboardingAnswers, OnboardingStep } from './onboarding-options'

/** The one-tap questions, asked while the Instagram lookup runs in the background. */
export const QUESTION_STEPS = ['goal', 'website', 'language', 'style', 'posts', 'frequency', 'handler', 'skill', 'referral'] as const

const isQuestion = (step: OnboardingStep) => (QUESTION_STEPS as readonly string[]).includes(step)

/**
 * The steps this user walks. After the Instagram login: the questions only. Without Instagram: the brand's own name
 * first. Otherwise the username, the questions, and only then "Ini akun kamu?", so the lookup has time to finish;
 * the brand's name follows when the lookup could not read the profile.
 */
export function stepsFor(answers: OnboardingAnswers, connected: boolean, unchecked: boolean): OnboardingStep[] {
  if (connected) return [...QUESTION_STEPS, 'done']
  if (answers.noInstagram) return ['instagram', 'brand', ...QUESTION_STEPS, 'logo', 'done']
  return ['instagram', ...QUESTION_STEPS, 'confirm', ...(unchecked ? ['brand' as const] : []), 'logo', 'done']
}

/** Whether a step has what it needs to move on. Website and logo may be skipped. */
export function isAnswered(step: OnboardingStep, answers: OnboardingAnswers, handle: string): boolean {
  switch (step) {
    case 'instagram': return handle.trim() !== ''
    case 'confirm': return answers.igUsername !== ''
    case 'brand': return answers.name.trim() !== ''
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

/** After `from`: the first question still open, or the first step that is not a question. Answered ones are not asked twice. */
export function nextOpenStep(steps: OnboardingStep[], answers: OnboardingAnswers, from: OnboardingStep): OnboardingStep {
  return steps.slice(steps.indexOf(from) + 1).find((step) => !isQuestion(step) || (step !== 'website' && !isAnswered(step, answers, ''))) ?? 'done'
}

/** A returning user continues at the first step they have not done. */
export function firstOpenStep(answers: OnboardingAnswers, connected: boolean, unchecked: boolean): OnboardingStep {
  const open = QUESTION_STEPS.find((step) => step !== 'website' && !isAnswered(step, answers, ''))
  if (connected) return open ?? 'referral'
  const named = answers.name.trim() !== ''
  if (answers.noInstagram) return named ? (open ?? 'logo') : 'brand'
  // A username is kept only once confirmed: one typed before the tab closed is asked again.
  if (answers.igUsername === '') return 'instagram'
  if (unchecked && !named) return 'brand'
  return open ?? 'logo'
}
