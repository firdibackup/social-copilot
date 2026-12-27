'use client'

import { useTranslations } from 'next-intl'
import { useActionState } from 'react'
import { Notice } from '@/components/notice'
import { VIDEO_ACCESS, type VideoAccess } from '@/lib/video-access-options'
import { saveVideoAccessAction, type FormState } from '../actions'
import { CARD, CARD_TITLE, FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'

const INITIAL: FormState = { error: null, success: null }

/** Who may use the video editor and Jadikan Reels; also the way to switch both off at once. */
export function VideoForm({ access }: { access: VideoAccess }) {
  const t = useTranslations('admin')
  const [state, action, saving] = useActionState(saveVideoAccessAction, INITIAL)

  return (
    <form action={action} className={CARD}>
      <div className="space-y-1">
        <h2 className={CARD_TITLE}>{t('videoForm.title')}</h2>
        <p className={HINT}>{t('videoForm.hint')}</p>
      </div>
      <label className={LABEL}>
        <span>{t('videoForm.access')}</span>
        <select name="access" defaultValue={access} className={FIELD}>
          {VIDEO_ACCESS.map((value) => <option key={value} value={value}>{t(`videoForm.options.${value}`)}</option>)}
        </select>
      </label>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <Notice tone="success">{state.success}</Notice>}
      <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>{saving ? t('settings_form.saving') : t('videoForm.save')}</button>
    </form>
  )
}
