import { describe, expect, it } from 'vitest'
import { EMPTY_ANSWERS, type OnboardingAnswers } from './onboarding-options'
import { firstOpenStep, nextOpenStep, stepsFor } from './onboarding-steps'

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
  it('asks the questions while the lookup runs and confirms the account after them', () => {
    expect(stepsFor(EMPTY_ANSWERS, false, false)).toEqual([
      'instagram', 'goal', 'website', 'language', 'style', 'posts', 'frequency', 'handler', 'skill', 'referral', 'confirm', 'logo', 'done',
    ])
  })

  it('asks the brand name after the confirmation when the profile could not be read', () => {
    expect(stepsFor(EMPTY_ANSWERS, false, true).slice(-4)).toEqual(['confirm', 'brand', 'logo', 'done'])
  })

  it('asks the brand name first without Instagram, and only the questions after the Instagram login', () => {
    expect(stepsFor({ ...EMPTY_ANSWERS, noInstagram: true }, false, false).slice(0, 3)).toEqual(['instagram', 'brand', 'goal'])
    expect(stepsFor(EMPTY_ANSWERS, true, false)).toEqual(['goal', 'website', 'language', 'style', 'posts', 'frequency', 'handler', 'skill', 'referral', 'done'])
  })
})

describe('nextOpenStep', () => {
  it('goes from the username to the first question, or straight to the confirmation when all are answered', () => {
    expect(nextOpenStep(stepsFor(EMPTY_ANSWERS, false, false), EMPTY_ANSWERS, 'instagram')).toBe('goal')
    expect(nextOpenStep(stepsFor(answered, false, false), answered, 'instagram')).toBe('confirm')
    expect(nextOpenStep(stepsFor({ ...answered, designStyle: '' }, false, false), { ...answered, designStyle: '' }, 'instagram')).toBe('style')
  })

  it('goes from a late brand name to the logo', () => {
    expect(nextOpenStep(stepsFor(answered, false, true), answered, 'brand')).toBe('logo')
  })
})

describe('firstOpenStep', () => {
  it('asks again for a username that was never confirmed', () => {
    expect(firstOpenStep(answered, false, false)).toBe('instagram')
  })

  it('continues a confirmed user at the first open question, then the logo', () => {
    expect(firstOpenStep({ ...answered, igUsername: 'kopisinar', designStyle: '' }, false, false)).toBe('style')
    expect(firstOpenStep({ ...answered, igUsername: 'kopisinar' }, false, false)).toBe('logo')
    expect(firstOpenStep({ ...answered, igUsername: 'kopisinar' }, false, true)).toBe('brand')
  })

  it('ends a connected user at the referral question', () => {
    expect(firstOpenStep(answered, true, false)).toBe('referral')
    expect(firstOpenStep(EMPTY_ANSWERS, true, false)).toBe('goal')
  })
})
