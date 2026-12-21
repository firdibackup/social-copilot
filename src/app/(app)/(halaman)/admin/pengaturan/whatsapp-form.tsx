'use client'

import { useTranslations } from 'next-intl'

import { useActionState } from 'react'
import { Notice } from '@/components/notice'
import { formatWhatsapp, whatsappLink } from '@/lib/whatsapp'
import { saveWhatsappAction, type FormState } from '../actions'
import { CARD, CARD_TITLE, FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'

const INITIAL: FormState = { error: null, success: null }

/** The number behind the floating WhatsApp button on the home page and the dashboard. */
export function WhatsappForm({ number }: { number: string }) {
  const t = useTranslations('admin')
  const [state, action, saving] = useActionState(saveWhatsappAction, INITIAL)

  return (
    <form action={action} className={CARD}>
      <div className="space-y-1">
        <h2 className={CARD_TITLE}>{t('whatsappForm.title')}</h2>
        <p className={HINT}>{t('whatsappForm.hint')}</p>
      </div>
      <label className={LABEL}>
        <span>{t('whatsappForm.number')}</span>
        <input name="whatsapp" type="tel" inputMode="tel" autoComplete="off" defaultValue={number ? formatWhatsapp(number) : ''} placeholder="0812 3456 7890" maxLength={24} className={FIELD} />
      </label>
      {number
        ? <a href={whatsappLink(number, '')} target="_blank" rel="noopener noreferrer" className="inline-block text-xs font-medium text-primary underline underline-offset-4">{t('whatsappForm.test')}</a>
        : <p className={HINT}>{t('whatsappForm.off')}</p>}
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <Notice tone="success">{state.success}</Notice>}
      <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>{saving ? t('settings_form.saving') : t('whatsappForm.save')}</button>
    </form>
  )
}
