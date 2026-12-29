import 'server-only'
import type { SettingsInput } from './admin-options'
import { DEFAULT_PLAN, DEFAULT_TRIAL_LIMITS, type Plan, type TrialLimits } from './billing-options'
import { env } from './env'
import { ConfigError, describeError } from './errors'
import { readChannelConfig, type ChannelConfig } from './image-channel-options'
import { db, unwrap } from './supabase'
import { readTrialLimits, trialLimitColumns } from './trial-limits-options'
import { readVideoAccess, type VideoAccess } from './video-access-options'

/** Verified on 2026-10-16. Overridable, since 9Router's image models change with its Codex version. */
export const DEFAULT_IMAGE_MODEL = 'cx/gpt-image-2.5-sunburst'

/** Gemini 3.1 Flash Image through 9Router's Antigravity account, checked on 2026-12-23. The Antigravity channel's default. */
export const GEMINI_IMAGE_MODEL = 'ag/gemini-3.1-flash-image'

/** Every AI request and credit check reads these, so they are kept this long per server process. */
const CACHE_MS = 30_000

export interface AppSettings {
  /** What an admin chose; null uses the default. */
  textModel: string | null
  /** The image model chosen before Saluran gambar existed; the ChatGPT channel starts from it. */
  imageModel: string | null
  /** Admin › Saluran gambar: which channels draw images, in what order. */
  imageChannels: ChannelConfig
  plan: Plan
  /** "Foto berita" on Boost FYP covers; off, every Boost cover is an AI picture (owner, 15 Dec 2026). */
  boostNewsPhotos: boolean
  /** The floating chat button's number ("62…", digits only); empty hides the button. */
  whatsappNumber: string
  /** Admin › Pengaturan › Paket gratis. */
  trialLimits: TrialLimits
  /** Admin › Pengaturan › Editor video: who may use it. */
  videoAccess: VideoAccess
  /** Admin › Pengaturan › Editor video: who may have a Reels made from a story. */
  reelAccess: VideoAccess
  /** Admin › Pengaturan › Editor video: who may put a Reels on the Instagram schedule. */
  reelPublish: VideoAccess
  /** Admin › Pengaturan › Editor video: who may take sound effects and backgrounds from our own library. */
  stockAccess: VideoAccess
  updatedAt: Date | null
}

interface SettingsRow {
  text_model: string | null
  image_model: string | null
  plan_name: string | null
  plan_price_idr: number | null
  plan_days: number | null
  plan_credits: number | null
  boost_news_photos?: boolean | null
  /** Missing until 20261221000000_tombol_whatsapp.sql runs. */
  whatsapp_number?: string | null
  /** Missing until 20261225000000_saluran_gambar.sql runs. */
  image_channels?: unknown
  /** Missing until 20261231000000_video_editor_4.sql runs. */
  video_access?: string | null
  /** Missing until 20270103000000_video_editor_7.sql runs. */
  reel_access?: string | null
  /** Missing until 20270101000000_video_editor_5.sql runs. */
  reel_publish?: string | null
  stock_access?: string | null
  updated_at: string
}

/** Carousely's admin chat (owner, 21 Dec 2026), used until an admin sets another one. */
export const DEFAULT_WHATSAPP = '6287731803158'

const defaults = (): AppSettings => ({
  textModel: null,
  imageModel: null,
  imageChannels: readChannelConfig(null, defaultImageModel()),
  plan: DEFAULT_PLAN,
  boostNewsPhotos: true,
  whatsappNumber: DEFAULT_WHATSAPP,
  trialLimits: DEFAULT_TRIAL_LIMITS,
  videoAccess: readVideoAccess(null),
  reelAccess: readVideoAccess(null),
  reelPublish: readVideoAccess(null),
  stockAccess: readVideoAccess(null),
  updatedAt: null,
})

let cached: { settings: AppSettings; at: number } | null = null

function fromRow(row: SettingsRow | null): AppSettings {
  if (!row) return defaults()
  return {
    textModel: row.text_model,
    imageModel: row.image_model,
    imageChannels: readChannelConfig(row.image_channels, row.image_model ?? defaultImageModel()),
    plan: {
      name: row.plan_name ?? DEFAULT_PLAN.name,
      priceIdr: row.plan_price_idr ?? DEFAULT_PLAN.priceIdr,
      days: row.plan_days ?? DEFAULT_PLAN.days,
      credits: row.plan_credits ?? DEFAULT_PLAN.credits,
    },
    boostNewsPhotos: row.boost_news_photos ?? true,
    whatsappNumber: row.whatsapp_number ?? DEFAULT_WHATSAPP,
    trialLimits: readTrialLimits(row),
    videoAccess: readVideoAccess(row.video_access),
    reelAccess: readVideoAccess(row.reel_access),
    reelPublish: readVideoAccess(row.reel_publish),
    stockAccess: readVideoAccess(row.stock_access),
    updatedAt: new Date(row.updated_at),
  }
}

/**
 * The admin's settings. When they can't be read (no migration yet, Supabase down), the defaults apply: the app keeps
 * working as it did before the admin page existed.
 */
export async function getAppSettings(now = Date.now()): Promise<AppSettings> {
  if (cached && now - cached.at < CACHE_MS) return cached.settings
  let settings = defaults()
  try {
    const row = unwrap(await db().from('app_settings').select('*').maybeSingle()) as SettingsRow | null
    settings = fromRow(row)
  } catch (error) {
    if (!(error instanceof ConfigError)) console.error('[pengaturan-app] gagal dibaca, pakai default:', describeError(error))
  }
  cached = { settings, at: now }
  return settings
}

/** For tests, and after a save in this process. */
export function clearSettingsCache(): void {
  cached = null
}

export const defaultTextModel = () => env('ROUTER_MODEL')
export const defaultImageModel = () => process.env.ROUTER_IMAGE_MODEL?.trim() || DEFAULT_IMAGE_MODEL

/**
 * Who writes ideas and scripts: Claude Sonnet wrote more useful scripts than the text model in a blind test
 * (10 Dec 2026, ParkSpring: concrete sums and scenes instead of safe generalities). ROUTER_WRITER_MODEL overrides it.
 */
export const DEFAULT_WRITER_MODEL = 'cc/claude-sonnet-5-5'
export const writerModel = () => process.env.ROUTER_WRITER_MODEL?.trim() || DEFAULT_WRITER_MODEL

/** The chat model every other text task uses. */
export async function textModel(): Promise<string> {
  return (await getAppSettings()).textModel ?? defaultTextModel()
}

/**
 * The image model named in the AI request log. Which channel really drew an image is counted apart, in
 * `image_channel_uses` (Admin › Saluran gambar).
 */
export async function imageModel(): Promise<string> {
  return (await getAppSettings()).imageModel ?? defaultImageModel()
}

/** The channel setting of Admin › Saluran gambar. */
export async function imageChannels(): Promise<ChannelConfig> {
  return (await getAppSettings()).imageChannels
}

export async function saveImageChannels(adminId: string, config: ChannelConfig): Promise<void> {
  unwrap(await db().from('app_settings').upsert({ id: true, image_channels: config, updated_at: new Date().toISOString(), updated_by: adminId }))
  clearSettingsCache()
}

export async function getPlan(): Promise<Plan> {
  return (await getAppSettings()).plan
}

export async function saveAppSettings(adminId: string, input: SettingsInput): Promise<void> {
  unwrap(
    await db()
      .from('app_settings')
      .upsert({
        id: true,
        text_model: input.textModel,
        plan_name: input.plan.name,
        plan_price_idr: input.plan.priceIdr,
        plan_days: input.plan.days,
        plan_credits: input.plan.credits,
        boost_news_photos: input.boostNewsPhotos,
        updated_at: new Date().toISOString(),
        updated_by: adminId,
      }),
  )
  clearSettingsCache()
}

/** The free plan's limits that apply now. */
export async function trialLimits(): Promise<TrialLimits> {
  return (await getAppSettings()).trialLimits
}

/** Lowering a limit takes nothing back: only the next use is refused. Leaves the other settings as they are. */
export async function saveTrialLimits(adminId: string, limits: TrialLimits): Promise<void> {
  unwrap(await db().from('app_settings').upsert({ id: true, ...trialLimitColumns(limits), updated_at: new Date().toISOString(), updated_by: adminId }))
  clearSettingsCache()
}

/** Other processes follow within CACHE_MS. Leaves the other settings as they are. */
export async function saveVideoAccess(adminId: string, { access, reels, publish, stock }: Record<'access' | 'reels' | 'publish' | 'stock', VideoAccess>): Promise<void> {
  unwrap(await db().from('app_settings').upsert({ id: true, video_access: access, reel_access: reels, reel_publish: publish, stock_access: stock, updated_at: new Date().toISOString(), updated_by: adminId }))
  clearSettingsCache()
}

/** `number` is normalized (normalizeWhatsapp) or empty to hide the button. Leaves the other settings as they are. */
export async function saveWhatsappNumber(number: string): Promise<void> {
  unwrap(await db().from('app_settings').upsert({ id: true, whatsapp_number: number }))
  clearSettingsCache()
}
