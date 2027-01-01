'use client'

import { useTranslations } from 'next-intl'
import { useActionState } from 'react'
import { Notice } from '@/components/notice'
import { VIDEO_ACCESS, type VideoAccess } from '@/lib/video-access-options'
import { saveVideoAccessAction, type FormState } from '../actions'
import { CARD, CARD_TITLE, FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'

const INITIAL: FormState = { error: null, success: null }

/** Who may use the video editor, Jadikan Reels, the Instagram schedule and the asset library, each with its own switch. The first one off closes them all. */
export function VideoForm({ access, reels, publish, stock }: { access: VideoAccess; reels: VideoAccess; publish: VideoAccess; stock: VideoAccess }) {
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
      <label className={LABEL}>
        <span>{t('videoForm.reels')}</span>
        <select name="reels" defaultValue={reels} aria-describedby="video-reels-hint" className={FIELD}>
          {VIDEO_ACCESS.map((value) => <option key={value} value={value}>{t(`videoForm.options.${value}`)}</option>)}
        </select>
      </label>
      <p id="video-reels-hint" className={HINT}>{t('videoForm.reelsHint')}</p>
      <label className={LABEL}>
        <span>{t('videoForm.publish')}</span>
        <select name="publish" defaultValue={publish} aria-describedby="video-publish-hint" className={FIELD}>
          {VIDEO_ACCESS.map((value) => <option key={value} value={value}>{t(`videoForm.options.${value}`)}</option>)}
        </select>
      </label>
      <p id="video-publish-hint" className={HINT}>{t('videoForm.publishHint')}</p>
      <label className={LABEL}>
        <span>{t('videoForm.stock')}</span>
        <select name="stock" defaultValue={stock} aria-describedby="video-stock-hint" className={FIELD}>
          {VIDEO_ACCESS.map((value) => <option key={value} value={value}>{t(`videoForm.options.${value}`)}</option>)}
        </select>
      </label>
      <p id="video-stock-hint" className={HINT}>{t('videoForm.stockHint')}</p>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <Notice tone="success">{state.success}</Notice>}
      <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>{saving ? t('settings_form.saving') : t('videoForm.save')}</button>
    </form>
  )
}
