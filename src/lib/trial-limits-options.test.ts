import { describe, expect, it } from 'vitest'
import { DEFAULT_TRIAL_LIMITS, freePublishUsedMessage, isFreePublishUsedMessage } from './billing-options'
import { parseTrialLimits, readTrialLimits, trialLimitColumns } from './trial-limits-options'

const form = (overrides: Record<string, string> = {}) => ({
  contents: '4', contentsBonus: '0', maxSlides: '8', chatMessages: '25', revision: '5', writing: '10', publish: '1', dailyContents: '200', storageMb: '75',
  videos: '2', videoSeconds: '45', videoRepeats: '0', videoStorageMb: '150', videoDays: '14',
  ...overrides,
})

describe('parseTrialLimits', () => {
  it('reads every field and writes them back as the app_settings columns', () => {
    const parsed = parseTrialLimits(form())
    expect(parsed).toEqual({ limits: { contents: 4, contentsBonus: 0, maxSlides: 8, chatMessages: 25, revision: 5, writing: 10, publish: 1, dailyContents: 200, storageMb: 75,
      videos: 2, videoSeconds: 45, videoRepeats: 0, videoStorageMb: 150, videoDays: 14 } })
    expect('limits' in parsed && trialLimitColumns(parsed.limits)).toEqual({
      trial_contents: 4, trial_contents_bonus: 0, trial_max_slides: 8, trial_chat_messages: 25,
      trial_revisions: 5, trial_writing: 10, trial_publish: 1, trial_daily_contents: 200, trial_storage_mb: 75,
      trial_videos: 2, trial_video_seconds: 45, trial_video_repeats: 0, trial_video_storage_mb: 150, trial_video_days: 14,
    })
  })

  it('names the first field that is not a whole number in its range', () => {
    expect(parseTrialLimits(form({ maxSlides: '11' }))).toEqual({ error: 'maxSlides' })
    expect(parseTrialLimits(form({ maxSlides: '0' }))).toEqual({ error: 'maxSlides' })
    expect(parseTrialLimits(form({ revision: '1.5' }))).toEqual({ error: 'revision' })
    expect(parseTrialLimits(form({ publish: '-1' }))).toEqual({ error: 'publish' })
    expect(parseTrialLimits(form({ chatMessages: '' }))).toEqual({ error: 'chatMessages' })
  })
})

describe('readTrialLimits', () => {
  it('keeps the defaults for columns that are missing or out of range', () => {
    expect(readTrialLimits(null)).toEqual(DEFAULT_TRIAL_LIMITS)
    expect(readTrialLimits({ trial_daily_contents: 80, trial_max_slides: 40, trial_publish: null })).toEqual({ ...DEFAULT_TRIAL_LIMITS, dailyContents: 80 })
  })
})

describe('isFreePublishUsedMessage', () => {
  it('recognises the worker message whatever the limit was', () => {
    expect(isFreePublishUsedMessage(freePublishUsedMessage(3))).toBe(true)
    expect(isFreePublishUsedMessage(freePublishUsedMessage(12, 'en'))).toBe(true)
    expect(isFreePublishUsedMessage('Akun Instagram berbeda')).toBe(false)
    expect(isFreePublishUsedMessage(null)).toBe(false)
  })
})
