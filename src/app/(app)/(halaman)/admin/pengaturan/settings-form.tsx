'use client'

import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useActionState, useState } from 'react'
import { Notice } from '@/components/notice'
import { MAX_GRANT_DAYS, PLAN_NAME_MAX_LENGTH } from '@/lib/admin-options'
import { contentCost } from '@/lib/billing-options'
import { formatDateTime } from '@/lib/format'
import { saveSettingsAction, type FormState } from '../actions'
import { ModelField } from '../model-field'
import { CARD, CARD_TITLE, FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'

const INITIAL: FormState = { error: null, success: null }

interface SettingsFormProps {
  values: {
    textModel: string
    planName: string
    planPrice: number
    planDays: number
    planCredits: number
    boostNewsPhotos: boolean
  }
  /** What applies when a model field is empty. */
  defaults: { textModel: string | null }
  textModels: string[]
  /** One-click text models; the field still takes any id 9Router knows. */
  textPresets: string[]
  /** Writes ideas and scripts, whatever the text model is. */
  writerModel: string
  updatedAt: string | null
}

export function SettingsForm({ values, defaults, textModels, textPresets, writerModel, updatedAt }: SettingsFormProps) {
  const locale = useLocale()

  const t = useTranslations('admin')

  const [state, action, saving] = useActionState(saveSettingsAction, INITIAL)
  const [textModel, setTextModel] = useState(values.textModel)
  const [credits, setCredits] = useState(String(values.planCredits))
  const perPost = Number(credits) > 0 ? Math.floor(Number(credits) / contentCost(3)) : null

  return (
    <form action={action} className="space-y-4">
      <section className={CARD}>
        <div className="space-y-1">
          <h2 className={CARD_TITLE}>{t('settings_form.aiModels')}</h2>
          <p className={HINT}>
            {t('settings_form.chooseFromTheListOrEnterA')}</p>
        </div>

        <ModelField
          name="textModel"
          label={t('settings_form.textModelCaptionsIdeasBrand')}
          kind="text"
          value={textModel}
          onChange={setTextModel}
          options={textModels}
          defaultModel={defaults.textModel}
          presets={textPresets}
        />
        <p className={HINT}>{t('settings_form.writerModelHint', { model: writerModel })}</p>
        <p className={HINT}>
          {t('settings_form.imageModelsMoved')}{' '}
          <Link href="/admin/saluran-gambar" className="font-medium text-zinc-900 underline">
            {t('admin_tabs.imageChannels')}
          </Link>
        </p>
      </section>

      <section className={CARD}>
        <div className="space-y-1">
          <h2 className={CARD_TITLE}>{t('settings_form.manualAccessDefaults')}</h2>
          <p className={HINT}>
            {t('settings_form.usedWhenAnAdminGrantsAccessManually')}</p>
        </div>
        <label className={LABEL}>
          <span>{t('settings_form.planName')}</span>
          <input name="planName" defaultValue={values.planName} maxLength={PLAN_NAME_MAX_LENGTH} required className={FIELD} />
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className={LABEL}>
            <span>{t('settings_form.priceRp')}</span>
            <input name="planPrice" type="number" min={0} step={1000} defaultValue={values.planPrice} required className={FIELD} />
          </label>
          <label className={LABEL}>
            <span>{t('settings_form.durationDays')}</span>
            <input name="planDays" type="number" min={1} max={MAX_GRANT_DAYS} defaultValue={values.planDays} required className={FIELD} />
          </label>
          <label className={LABEL}>
            <span>{t('settings_form.aiCreditsPerPeriod')}</span>
            <input
              name="planCredits"
              type="number"
              min={1}
              value={credits}
              onChange={(event) => setCredits(event.target.value)}
              required
              className={FIELD}
            />
          </label>
        </div>
        {perPost !== null && <p className={HINT}>{t('settings_form.enoughForAbout')} {perPost} {t('settings_form.label3SlideCarouselPostsPerPeriod')}</p>}
      </section>

      <section className={CARD}>
        <h2 className={CARD_TITLE}>{t('settings_form.boost')}</h2>
        <label className="flex items-start gap-3 text-sm">
          <input name="boostNewsPhotos" type="checkbox" defaultChecked={values.boostNewsPhotos} className="mt-1 size-4" />
          <span className="space-y-1">
            <span className="block font-medium">{t('settings_form.boostNewsPhotos')}</span>
            <span className={`block ${HINT}`}>{t('settings_form.boostNewsPhotosHint')}</span>
          </span>
        </label>
      </section>

      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <Notice tone="success">{state.success}</Notice>}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
          {saving ? t('settings_form.saving') : t('settings_form.saveModelsManualAccess')}
        </button>
        {updatedAt && <span className="text-xs text-zinc-500">{t('settings_form.lastUpdated')} {formatDateTime(new Date(updatedAt), locale)}</span>}
      </div>
    </form>
  )
}
