import { DEFAULT_TRIAL_LIMITS, type TrialLimits } from './billing-options'

/** The Paket gratis card's fields in order, with the app_settings column and the range a save accepts. */
export const TRIAL_LIMIT_FIELDS: { key: keyof TrialLimits; column: string; min: number; max: number }[] = [
  { key: 'contents', column: 'trial_contents', min: 0, max: 100 },
  { key: 'contentsBonus', column: 'trial_contents_bonus', min: 0, max: 100 },
  { key: 'maxSlides', column: 'trial_max_slides', min: 1, max: 10 },
  { key: 'chatMessages', column: 'trial_chat_messages', min: 0, max: 1000 },
  { key: 'revision', column: 'trial_revisions', min: 0, max: 1000 },
  { key: 'writing', column: 'trial_writing', min: 0, max: 1000 },
  { key: 'publish', column: 'trial_publish', min: 0, max: 1000 },
  { key: 'dailyContents', column: 'trial_daily_contents', min: 0, max: 100_000 },
  { key: 'storageMb', column: 'trial_storage_mb', min: 1, max: 100_000 },
  { key: 'videos', column: 'trial_videos', min: 0, max: 1000 },
  { key: 'videoSeconds', column: 'trial_video_seconds', min: 3, max: 90 },
  { key: 'videoRepeats', column: 'trial_video_repeats', min: 0, max: 100 },
  { key: 'videoStorageMb', column: 'trial_video_storage_mb', min: 1, max: 100_000 },
  { key: 'videoDays', column: 'trial_video_days', min: 1, max: 365 },
]

/** The limits in an app_settings row; a missing or broken column (before its migration) keeps the default. */
export function readTrialLimits(row: object | null): TrialLimits {
  const limits = { ...DEFAULT_TRIAL_LIMITS }
  for (const { key, column, min, max } of TRIAL_LIMIT_FIELDS) {
    const value = (row as Record<string, unknown> | null)?.[column]
    if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) limits[key] = value
  }
  return limits
}

/** The card's form: every field a whole number in its range, or the first field that isn't. */
export function parseTrialLimits(fields: Record<string, unknown>): { limits: TrialLimits } | { error: keyof TrialLimits } {
  const limits = { ...DEFAULT_TRIAL_LIMITS }
  for (const { key, min, max } of TRIAL_LIMIT_FIELDS) {
    const text = typeof fields[key] === 'string' ? (fields[key] as string).trim() : ''
    if (!/^\d{1,6}$/.test(text)) return { error: key }
    const value = Number(text)
    if (value < min || value > max) return { error: key }
    limits[key] = value
  }
  return { limits }
}

/** The row to upsert for `limits`. */
export const trialLimitColumns = (limits: TrialLimits): Record<string, number> =>
  Object.fromEntries(TRIAL_LIMIT_FIELDS.map(({ key, column }) => [column, limits[key]]))
