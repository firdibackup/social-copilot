
import { getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { Notice } from '@/components/notice'
import { DEFAULT_IMAGE_MODEL, GEMINI_IMAGE_MODEL, defaultImageModel, getAppSettings } from '@/lib/app-settings'
import { requireAdmin } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { listModels } from '@/lib/nine-router'
import { SettingsForm } from './settings-form'
import { BillingForm } from './billing-form'
import { WhatsappForm } from './whatsapp-form'
import { getBillingCatalog } from '@/lib/billing-catalog'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('admin')
  return { title: t('settingsPage.settingsAdmin') }
}

/** The text model verified on 2026-10-16, offered as a one-click choice beside the Claude models 9Router lists. */
const VERIFIED_TEXT_MODEL = 'cc/claude-haiku-4-5-20251001'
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
  // /models doesn't list image models (they are in the 9Router dashboard), so the checked ones are listed by hand.
  const imageModels = [...new Set([DEFAULT_IMAGE_MODEL, GEMINI_IMAGE_MODEL, ...models.filter((model) => /image|dall-?e|imagen/i.test(model))])]
  const textModels = models.filter((model) => !imageModels.includes(model))
  const presets = [...new Set([VERIFIED_TEXT_MODEL, ...textModels.filter((model) => /claude/i.test(model))])].slice(0, MAX_PRESETS)

  return (
    <div className="max-w-3xl space-y-4">
      {billing ? <BillingForm key={billing.version} {...billing} /> : <Notice tone="warning">{t('settingsPage.runTheBillingCatalogMigrationToConfigure')}</Notice>}
      <WhatsappForm key={settings.whatsappNumber} number={settings.whatsappNumber} />
      {modelsError && <Notice tone="warning">{modelsError}</Notice>}
      <SettingsForm
        values={{
          textModel: settings.textModel ?? '',
          imageModel: settings.imageModel ?? '',
          planName: settings.plan.name,
          planPrice: settings.plan.priceIdr,
          planDays: settings.plan.days,
          planCredits: settings.plan.credits,
          boostNewsPhotos: settings.boostNewsPhotos,
        }}
        defaults={{ textModel: envTextModel, imageModel: defaultImageModel() }}
        textModels={textModels}
        textPresets={presets}
        imageModels={imageModels}
        updatedAt={settings.updatedAt?.toISOString() ?? null}
      />
    </div>
  )
}
