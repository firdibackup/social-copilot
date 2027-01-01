import { describe, expect, it } from 'vitest'
import { EMPTY_ANSWERS, type OnboardingAnswers } from './onboarding-options'
import { firstOpenStep, isAnswered, stepsFor } from './onboarding-steps'

const answered: OnboardingAnswers = {
  ...EMPTY_ANSWERS,
  goal: 'sales',
  captionLanguage: 'id',
  designStyle: 'bold',
  postsPerWeek: 3,
  postsLastMonth: 'few',
  handler: 'self',
  skillLevel: 'new',
  referralSource: 'TikTok',
}

describe('stepsFor', () => {
  it('starts with the Instagram login, and asks only the questions after it', () => {
    expect(stepsFor(false)).toEqual(['instagram', 'goal', 'website', 'language', 'style', 'look', 'posts', 'frequency', 'handler', 'skill', 'referral', 'done'])
    expect(stepsFor(true)).toEqual(['goal', 'website', 'language', 'style', 'look', 'posts', 'frequency', 'handler', 'skill', 'referral', 'done'])
  })
})

describe('isAnswered', () => {
  it('lets the colours and fonts be skipped: Instagram and the design style fill them', () => {
    expect(isAnswered('look', EMPTY_ANSWERS)).toBe(true)
  })

  it('never lets the Instagram step be passed without logging in, even with a username typed earlier', () => {
    expect(isAnswered('instagram', { ...answered, igUsername: 'kopisinar' })).toBe(false)
  })
})

describe('firstOpenStep', () => {
  it('sends a user without the login to it, whatever they answered before', () => {
    expect(firstOpenStep({ ...answered, igUsername: 'kopisinar' }, false)).toBe('instagram')
    expect(firstOpenStep({ ...EMPTY_ANSWERS, noInstagram: true, name: 'Kopi Senja' }, false)).toBe('instagram')
  })

  it('continues a connected user at the first open question, else the referral question', () => {
    expect(firstOpenStep({ ...answered, designStyle: '' }, true)).toBe('style')
    expect(firstOpenStep(answered, true)).toBe('referral')
    expect(firstOpenStep(EMPTY_ANSWERS, true)).toBe('goal')
  })
})
