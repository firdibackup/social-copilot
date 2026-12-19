import type { Locale } from '@/i18n/locale-config'
import idCommon from '../../messages/id/common.json'
import enCommon from '../../messages/en/common.json'

/**
 * The answer to making content in a placeholder account (isProvisionalAccount): the owner started before the
 * Instagram login became mandatory. The client opens the login dialog on it.
 */
export const instagramLoginMessage = (locale: Locale = 'id') => (locale === 'en' ? enCommon : idCommon).instagramLogin.needed
