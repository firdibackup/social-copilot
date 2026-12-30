
import { getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { Notice } from '@/components/notice'
import { getAppSettings, writerModel } from '@/lib/app-settings'
import { requireAdmin } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { isImageModel, listModels } from '@/lib/nine-router'
import { SettingsForm } from './settings-form'
import { BillingForm } from './billing-form'
import { TrialForm } from './trial-form'
import { VideoForm } from './video-form'
import { WhatsappForm } from './whatsapp-form'
import { getBillingCatalog } from '@/lib/billing-catalog'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('settingsPage.settingsAdmin') }
}

/** The text model verified on 2026-10-16, offered as a one-click choice beside the Claude models 9Router lists. */
const MAX_PRESETS = 4

export default async function AdminPengaturanPage() {
  const t = await getTranslations('admin')

  return (
    <Suspense fallback={<LoadingState variant="form" className="max-w-3xl" label={t('settingsPage.loadingSettings')} />}>
      <Settings />
    </Suspense>
  )
}

async function Settings() {
  const t = await getTranslations('admin')

  await connection()
  await requireAdmin()
  const settings = await getAppSettings()
  const billing = await getBillingCatalog().catch(() => null)
  const envTextModel = process.env.ROUTER_MODEL?.trim() || null
  let models: string[] = []
  let modelsError: string | null = null
  try {
    models = await listModels()
  } catch (error) {
    console.error('[admin] daftar model 9Router gagal:', describeError(error))
    modelsError = t('settingsPage.couldnTFetchTheModelListFrom')
  }
  // Image models are set on Admin › Saluran gambar.
  const textModels = models.filter((model) => !isImageModel(model))
  const presets = [...new Set([writerModel(), ...(envTextModel ? [envTextModel] : []), ...textModels.filter((model) => /claude/i.test(model))])].slice(0, MAX_PRESETS)

  return (
    <div className="max-w-3xl space-y-4">
      {billing ? <BillingForm key={billing.version} {...billing} /> : <Notice tone="warning">{t('settingsPage.runTheBillingCatalogMigrationToConfigure')}</Notice>}
      <TrialForm key={Object.values(settings.trialLimits).join('-')} limits={settings.trialLimits} />
      <WhatsappForm key={settings.whatsappNumber} number={settings.whatsappNumber} />
      <VideoForm key={`${settings.videoAccess}-${settings.reelAccess}-${settings.reelPublish}-${settings.stockAccess}`} access={settings.videoAccess} reels={settings.reelAccess} publish={settings.reelPublish} stock={settings.stockAccess} />
      {modelsError && <Notice tone="warning">{modelsError}</Notice>}
      <SettingsForm
        values={{
          textModel: settings.textModel ?? '',
          planName: settings.plan.name,
          planPrice: settings.plan.priceIdr,
          planDays: settings.plan.days,
          planCredits: settings.plan.credits,
          boostNewsPhotos: settings.boostNewsPhotos,
        }}
        defaults={{ textModel: envTextModel }}
        textModels={textModels}
        textPresets={presets}
        writerModel={writerModel()}
        updatedAt={settings.updatedAt?.toISOString() ?? null}
      />
    </div>
  )
}
