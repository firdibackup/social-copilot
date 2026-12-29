'use client'

import { useTranslations } from 'next-intl'
import { useActionState, useState } from 'react'
import { Notice } from '@/components/notice'
import { ANTIGRAVITY_MODEL, CHATGPT_MODEL, CHANNEL_MODES, OTHER_CHATGPT_MODELS, type ChannelConfig, type ChannelMode, type ImageChannel } from '@/lib/image-channel-options'
import type { FormState } from '../actions'
import { ModelField } from '../model-field'
import { BUTTON, HINT, PRIMARY_BUTTON } from '../ui'
import { saveImageChannelsAction } from './actions'

const INITIAL: FormState = { error: null, success: null }

/** The order of the funnel, round robin or prioritas, which channels are on, and the 9Router model of each. */
export function ChannelForm({ config, imageModels }: { config: ChannelConfig; imageModels: string[] }) {
  const t = useTranslations('admin')
  const [state, action, saving] = useActionState(saveImageChannelsAction, INITIAL)
  const [order, setOrder] = useState(config.order)
  const [mode, setMode] = useState<ChannelMode>(config.mode)
  // Empty is "Pakai default": the channel's default model.
  const [antigravity, setAntigravity] = useState(config.models.antigravity === ANTIGRAVITY_MODEL ? '' : config.models.antigravity)
  const [chatgpt, setChatgpt] = useState(config.models.chatgpt === CHATGPT_MODEL ? '' : config.models.chatgpt)

  const move = (index: number, by: -1 | 1) =>
    setOrder((current) => {
      const next = [...current]
      ;[next[index], next[index + by]] = [next[index + by], next[index]]
      return next
    })

  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="order" value={order.join(',')} />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-zinc-900">{t('imageChannels.form.mode')}</legend>
        {CHANNEL_MODES.map((value) => (
          <label key={value} className="flex items-start gap-3 text-sm">
            <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-1 size-4" />
            <span>
              <span className="block font-medium">{t(`imageChannels.modes.${value}.label`)}</span>
              <span className={`block ${HINT}`}>{t(`imageChannels.modes.${value}.hint`)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-zinc-900">{t('imageChannels.form.order')}</legend>
        <ol className="space-y-2">
          {order.map((channel: ImageChannel, index) => (
            <li key={channel} className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-200 px-3 py-2 text-sm">
              <span className="w-5 text-zinc-500">{index + 1}.</span>
              <label className="flex flex-1 items-center gap-2 font-medium">
                <input type="checkbox" name={`enabled_${channel}`} defaultChecked={config.enabled[channel]} className="size-4" />
                {t(`imageChannels.names.${channel}`)}
              </label>
              <button type="button" onClick={() => move(index, -1)} disabled={index === 0} className={BUTTON} aria-label={t('imageChannels.form.up')}>
                ↑
              </button>
              <button type="button" onClick={() => move(index, 1)} disabled={index === order.length - 1} className={BUTTON} aria-label={t('imageChannels.form.down')}>
                ↓
              </button>
            </li>
          ))}
        </ol>
        <p className={HINT}>{t('imageChannels.form.orderHint')}</p>
      </fieldset>

      <ModelField
        name="model_antigravity"
        label={t('imageChannels.form.model', { name: t('imageChannels.names.antigravity') })}
        kind="image"
        value={antigravity}
        onChange={setAntigravity}
        options={imageModels}
        defaultModel={ANTIGRAVITY_MODEL}
        presets={[]}
        note={t('settings_form.imageTestsTake3060SecondsAnd')}
      />
      <ModelField
        name="model_chatgpt"
        label={t('imageChannels.form.model', { name: t('imageChannels.names.chatgpt') })}
        kind="image"
        value={chatgpt}
        onChange={setChatgpt}
        options={imageModels}
        defaultModel={CHATGPT_MODEL}
        presets={OTHER_CHATGPT_MODELS}
        note={t('settings_form.imageTestsTake3060SecondsAnd')}
      />

      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.success && <Notice tone="success">{state.success}</Notice>}
      <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
        {saving ? t('settings_form.saving') : t('imageChannels.form.save')}
      </button>
    </form>
  )
}
