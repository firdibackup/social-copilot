'use client'

import { useTranslations } from 'next-intl'
import { useActionState } from 'react'
import { Notice } from '@/components/notice'
import type { TrialLimits } from '@/lib/billing-options'
import { TRIAL_LIMIT_FIELDS } from '@/lib/trial-limits-options'
import { saveTrialLimitsAction, type FormState } from '../actions'
import { CARD, CARD_TITLE, FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'

const INITIAL: FormState = { error: null, success: null }

/** What a user without a paid period may use, in total and never reset; the last field caps every free user together. */
export function TrialForm({ limits }: { limits: TrialLimits }) {
  const t = useTranslations('admin')
  const [state, action, saving] = useActionState(saveTrialLimitsAction, INITIAL)

  return (
    <form action={action} className={CARD}>
      <div className="space-y-1">
        <h2 className={CARD_TITLE}>{t('trialForm.title')}</h2>
        <p className={HINT}>{t('trialForm.hint')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {TRIAL_LIMIT_FIELDS.map(({ key, min, max }) => (
          <label key={key} className={LABEL}>
            <span>{t(`trialForm.fields.${key}.label`)}</span>
            <input name={key} type="number" inputMode="numeric" required min={min} max={max} step={1} defaultValue={limits[key]} className={`${FIELD} tabular-nums`} />
            <span className={HINT}>{t(`trialForm.fields.${key}.hint`)}</span>
          </label>
        ))}
      </div>
      <p className="rounded-xl bg-accent/5 px-3 py-2 text-xs text-ink">{t('trialForm.applies')}</p>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <Notice tone="success">{state.success}</Notice>}
      <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>{saving ? t('settings_form.saving') : t('trialForm.save')}</button>
    </form>
  )
}
