'use client'

import { useTranslations } from 'next-intl'
import { useActionState } from 'react'
import { Notice } from '@/components/notice'
import type { FormState } from '../actions'
import { BUTTON, DANGER_BUTTON, FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'
import { apifyKeyAction, saveApifyKeyAction } from './actions'

const INITIAL: FormState = { error: null, success: null }

/** Pastes a key into one slot. The field is never filled back: the key spends the Apify account's money. */
export function KeyForm({ slot, hasKey }: { slot: number; hasKey: boolean }) {
  const t = useTranslations('admin')
  const [state, action, saving] = useActionState(saveApifyKeyAction, INITIAL)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="slot" value={slot} />
      <label className={LABEL}>
        <span>{hasKey ? t('apify.replace') : t('apify.add')}</span>
        <input
          type="password"
          name="token"
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="apify_api_…"
          className={`${FIELD} font-mono text-xs`}
        />
      </label>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <Notice tone="success">{state.success}</Notice>}
      <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
        {saving ? t('apify.checking') : t('apify.save')}
      </button>
    </form>
  )
}

/** Aktifkan/Nonaktifkan and Hapus of one saved key. */
export function KeyButtons({ slot, active }: { slot: number; active: boolean }) {
  const t = useTranslations('admin')
  const [state, action, busy] = useActionState(apifyKeyAction, INITIAL)
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="slot" value={slot} />
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="intent" value={active ? 'off' : 'on'} disabled={busy} className={BUTTON}>
          {active ? t('apify.turnOff') : t('apify.turnOn')}
        </button>
        <button
          type="submit"
          name="intent"
          value="delete"
          disabled={busy}
          className={DANGER_BUTTON}
          onClick={(event) => {
            if (!window.confirm(t('apify.deleteConfirm', { slot }))) event.preventDefault()
          }}
        >
          {t('apify.delete')}
        </button>
      </div>
      {state.error && <Notice tone="error">{state.error}</Notice>}
    </form>
  )
}

/** Reads every active key's usage from Apify now instead of waiting for the worker's 10 minutes. */
export function CheckButton() {
  const t = useTranslations('admin')
  const [state, action, busy] = useActionState(apifyKeyAction, INITIAL)
  return (
    <form action={action} className="space-y-2">
      <button type="submit" name="intent" value="check" disabled={busy} className={BUTTON}>
        {busy ? t('apify.checking') : t('apify.checkNow')}
      </button>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <p className={HINT}>{state.success}</p>}
    </form>
  )
}
