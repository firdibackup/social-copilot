import type { TrialLimits } from './billing-options'

/** The numbers in the public copy about the free plan, passed to its messages; 0 leaves that number out of the sentence. */
export type TrialOffer = { contents: number; chats: number }

export const NO_TRIAL_OFFER: TrialOffer = { contents: 0, chats: 0 }

/** Everything a new account gets once it has connected Instagram, which the onboarding asks for first. */
export const trialOffer = (limits: Pick<TrialLimits, 'contents' | 'contentsBonus' | 'chatMessages'>): TrialOffer =>
  ({ contents: limits.contents + limits.contentsBonus, chats: limits.chatMessages })
