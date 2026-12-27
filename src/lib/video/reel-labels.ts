import type { Locale } from '@/i18n/locale-config'
import en from '../../../messages/en/video.json'
import id from '../../../messages/id/video.json'

/** The fixed words that stand in the video itself, in the language of the video. */
export const videoLabels = (language: string) => (language === 'en' ? en : id).reelLabel satisfies Record<string, string>
export const sourceLabel = (name: string, language: Locale | 'mixed') => `${videoLabels(language).source}: ${name}`
