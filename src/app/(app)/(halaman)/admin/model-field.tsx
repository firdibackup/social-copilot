'use client'

import { intlLocale } from '@/i18n/locale-config'
import { useLocale, useTranslations } from 'next-intl'
import { useState, useTransition } from 'react'
import { Notice } from '@/components/notice'
import { MODEL_MAX_LENGTH } from '@/lib/admin-options'
import { testModelAction, type ModelTestResult } from './actions'
import { BUTTON, FIELD, HINT, LABEL } from './ui'

/** A model id field with the 9Router list, one-click presets and a live Tes; shared by Pengaturan and Saluran gambar. */
interface ModelFieldProps {
  name: string
  label: string
  kind: 'text' | 'image'
  value: string
  onChange: (value: string) => void
  options: string[]
  defaultModel: string | null
  presets: string[]
  note?: string
}

export function ModelField({ name, label, kind, value, onChange, options, defaultModel, presets, note }: ModelFieldProps) {
  const locale = useLocale()
  const t = useTranslations('admin')

  const [result, setResult] = useState<ModelTestResult | null>(null)
  const [testing, startTest] = useTransition()
  const listId = `${name}-options`
  const tested = value.trim() || defaultModel || ''

  const test = () =>
    startTest(async () => {
      setResult(null)
      setResult(await testModelAction(kind, tested))
    })

  return (
    <div className="space-y-2">
      <label className={LABEL}>
        <span>{label}</span>
        <div className="flex flex-wrap gap-2">
          <input
            name={name}
            list={listId}
            value={value}
            onChange={(event) => {
              onChange(event.target.value)
              setResult(null)
            }}
            placeholder={defaultModel ? t('settings_form.default', { v0: defaultModel }) : t('settings_form.enterModelId')}
            maxLength={MODEL_MAX_LENGTH}
            autoComplete="off"
            spellCheck={false}
            className={`${FIELD} min-w-0 flex-1 font-mono`}
          />
          <button type="button" onClick={test} disabled={testing || !tested} className={BUTTON}>
            {testing ? t('settings_form.testing') : t('settings_form.test')}
          </button>
        </div>
      </label>
      <datalist id={listId}>
        {options.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
      {(presets.length > 0 || value) && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                onChange(preset)
                setResult(null)
              }}
              className={`rounded-full border px-2.5 py-1 font-mono text-xs ${value === preset ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-200 text-zinc-700 hover:bg-zinc-50'}`}
            >
              {preset}
            </button>
          ))}
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('')
                setResult(null)
              }}
              className="rounded-full border border-zinc-200 px-2.5 py-1 text-xs text-zinc-700 hover:bg-zinc-50"
            >
              {t('settings_form.useDefault')}</button>
          )}
        </div>
      )}
      <p className={HINT}>
        {options.length > 0 ? t('settings_form.modelsAvailableInTheList', { v0: options.length }) : ''}
        {note}
      </p>
      {result && (
        <div className="space-y-2">
          <Notice tone={result.ok ? 'success' : 'error'}>
            {result.ok ? t('settings_form.success') : t('settings_form.failed')} ({(result.ms / 1000).toLocaleString(intlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} {t('settings_form.sec')} {tested}): {result.message}
          </Notice>
          {result.ok && result.preview && (
            // eslint-disable-next-line @next/next/no-img-element -- a data URL from the test, not a page asset
            <img src={result.preview} alt={t('settings_form.imageModelTestResult')} className="size-32 rounded-lg border border-zinc-200" />
          )}
        </div>
      )}
    </div>
  )
}
