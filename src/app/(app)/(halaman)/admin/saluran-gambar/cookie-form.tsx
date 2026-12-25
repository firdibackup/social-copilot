'use client'

import { useTranslations } from 'next-intl'
import { useActionState } from 'react'
import { Notice } from '@/components/notice'
import type { FormState } from '../actions'
import { FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'
import { saveGeminiCookieAction } from './actions'

const INITIAL: FormState = { error: null, success: null }

/** Pastes a new cookie. The field is never filled back: the cookie is a password to the Google account. */
export function CookieForm() {
  const t = useTranslations('admin')
  const [state, action, saving] = useActionState(saveGeminiCookieAction, INITIAL)

  return (
    <form action={action} className="space-y-3">
      <label className={LABEL}>
        <span>{t('imageChannels.cookie.label')}</span>
        <textarea
          name="cookie"
          rows={3}
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="__Secure-1PSID=…; __Secure-1PSIDTS=…; …"
          className={`${FIELD} font-mono text-xs [-webkit-text-security:disc]`}
        />
      </label>
      <p className={HINT}>{t('imageChannels.cookie.hint')}</p>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <Notice tone="success">{state.success}</Notice>}
      <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
        {saving ? t('settings_form.saving') : t('imageChannels.cookie.save')}
      </button>
    </form>
  )
}
