import 'server-only'
import { cache } from 'react'
import { getPlan, textModel, trialLimits } from './app-settings'
import { creditsUsed, getCurrentPeriod, type Period } from './billing'
import { TRIAL_COUNTED, TRIAL_TASKS, trialLimitMessage, trialScriptLimit, type TrialCounter, type TrialStatus } from './billing-options'
import { PICTURE_UNREADABLE } from './attachment-options'
import { getBillingCatalog } from './billing-catalog'
import { getAccountBrandContext, getBrandContext } from './brand'
import { lengthOf, truncate, type BrandContext } from './brand-options'
import { describeError } from './errors'
import { formatShortDate } from './format'
import { RouterApiError } from './nine-router'
import { describeStrategy } from './strategy-options'
import { db, unwrap } from './supabase'

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null

const SNIPPET_LENGTH = 120

/** Owner text goes between triple quotes, apart from the instructions. */
export const quote = (text: string) => `"""\n${text}\n"""`

const BRAND_LINES: [keyof BrandContext, string][] = [
  ['name', 'Nama'],
  ['category', 'Kategori'],
  ['description', 'Deskripsi'],
  ['audience', 'Audiens utama'],
  ['voice', 'Gaya bahasa'],
  ['wordsUse', 'Kata atau frasa khas (pakai sesekali, bukan wajib di setiap hook atau CTA)'],
  ['wordsAvoid', 'Hindari kata atau gaya ini'],
  ['designRules', 'Batasan desain gambar (scene wajib mematuhinya)'],
]

/** The brand kit as prompt text, with its content strategy. Facts are owner text, so they are quoted. */
export function describeBrand(brand: BrandContext): string {
  const lines = BRAND_LINES.filter(([field]) => brand[field]).map(([field, label]) => `${label}: ${brand[field]}`)
  if (brand.facts) lines.push(`Fakta brand yang boleh dipakai:\n${quote(brand.facts)}`)
  const strategy = brand.strategy ? ['', describeStrategy(brand.strategy)] : []
  return ['Tentang brand (ikuti gaya bahasanya):', ...lines, ...strategy, '', ''].join('\n')
}

/** The model answered, but not with the JSON asked for. `snippet` is the start of its answer. */
export class AiOutputError extends Error {
  override name = 'AiOutputError'

  constructor(readonly snippet: string) {
    super(`Jawaban AI tidak bisa dibaca: ${snippet}`)
  }
}

/** The model says it can't read the picture a task depends on: nothing is made up in its place, and nothing is charged. */
export class PictureUnreadable extends Error {
  override name = 'PictureUnreadable'
}

export function snippetOf(content: string): string {
  const flat = content.replace(/\s+/g, ' ').trim()
  return lengthOf(flat) > SNIPPET_LENGTH ? `${truncate(flat, SNIPPET_LENGTH)}…` : flat
}

/** Takes the outermost `{…}`, so ```json fences or a sentence around the object don't matter. */
export function readJson(content: string): Json | null {
  const start = content.indexOf('{')
  const end = content.lastIndexOf('}')
  if (start === -1 || end < start) return null
  try {
    const value: unknown = JSON.parse(content.slice(start, end + 1))
    return isObject(value) ? value : null
  } catch {
    return null
  }
}

/** Trimmed, non-empty, distinct strings, at most `max` of them. */
export function cleanList(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return []
  const items = value.filter((item): item is string => typeof item === 'string').map((item) => item.trim())
  return [...new Set(items.filter(Boolean))].slice(0, max)
}

/** No paid period covers now, or its credits are spent. The message is safe to show to the user. */
export class AiLimitError extends Error {
  override name = 'AiLimitError'
}

/** The free trial doesn't cover this, or is used up. Its message is what the client opens the upgrade dialog on. */
export class TrialLimitError extends AiLimitError {
  override name = 'TrialLimitError'
  constructor() { super(trialLimitMessage()) }
}

/** A free user's scripts for the carousel they can still make are written; the last one stays usable. */
export class ScriptLimitError extends AiLimitError {
  override name = 'ScriptLimitError'
  constructor() { super('Jatah menulis skrip gratis untuk konten ini sudah terpakai. Skrip terakhirmu tetap bisa dipakai dan diubah.') }
}

/** Every kind of 9Router request; each costs TASK_CREDITS of the period's plan credits (getPlan()). */
export type LoggedTask =
  | 'content'
  | 'content_slide'
  | 'slide_edit'
  | 'caption_edit'
  /** Write a new Threads chain from the owner's topic. */
  | 'threads_write'
  /** Rewrite a Threads chain or one post in it. */
  | 'threads_edit'
  | 'content_ideas'
  | 'content_script'
  | 'brand_profile'
  | 'brand_visual'
  | 'brand_strategy'
  | 'website_catalog'
  | 'asset_tags'
  | 'reply_draft'
  | 'template_analysis'
  /** Brand › Referensi: the label and layout of designs cut from a grid picture, one batch per request. */
  | 'reference_labels'
  /** One message to Mimo, the chat, however many tools it ran. */
  | 'chat'
  /** One Intel Kompetitor run (Apify) inside a Mimo message. */
  | 'deep_search'
  /** The rolling summary of a Mimo conversation, written after the answer. */
  | 'chat_summary'
  /**
   * ✨ Lapisan ajaib: a finished slide split into a clean background and editable text (units: magicLayerUnits),
   * and the editor's "Pisahkan objek" on the background or an image layer (units: OBJECT_SPLIT_UNITS).
   */
  | 'magic_layers'
  /** Brand › Akun acuan tulisan: finding a niche account and reading its carousels (Apify + AI), never charged. */
  | 'editorial_reference'
  /** One MP4 from the video editor, drawn by our own worker. */
  | 'video_export'

interface GenerationLog {
  reservation_id?: string | null
  user_id: string
  task: LoggedTask
  credits: number
  /** Never image data: it would bloat the table. */
  input: unknown
  output: unknown
  model: string
  status: 'ok' | 'failed'
  error: string | null
  duration_ms: number
}

export interface Credits {
  remaining: number
  period: Period
}

/** Credits left in the user's current period. A count that can't be read throws, so AI stops rather than runs free. */
export async function remainingCredits(userId: string): Promise<Credits> {
  const period = await getCurrentPeriod(userId)
  if (!period) throw new TrialLimitError()
  const [plan, used] = await Promise.all([period.plan ?? getPlan(), creditsUsed(userId, period.start)])
  return { remaining: Math.max(0, plan.credits - used), period }
}

/** What a user without a paid period has used of the trial, or null for a paying user. Cached per request: the app's header and sidebar both show it. */
export const trialStatus = cache(async (userId: string): Promise<TrialStatus | null> => {
  if (await getCurrentPeriod(userId)) return null
  const [row, limits] = await Promise.all([db().rpc('trial_status', { p_user: userId }), trialLimits()])
  const status = unwrap(row) as Record<string, unknown> | null
  const count = (key: string) => (typeof status?.[key] === 'number' ? (status[key] as number) : null)
  const [contentLimit, contentUsed, chatUsed, revisionUsed] = ['content_limit', 'content_used', 'chat_used', 'revision_used'].map(count)
  if (contentLimit === null || contentUsed === null || chatUsed === null || revisionUsed === null) {
    throw new Error('Supabase: jatah gratis tidak terbaca; sudah menjalankan migrasi free access?')
  }
  // Missing until 20261222000000 runs: nothing published for free yet.
  return { contentLimit, contentUsed, chatUsed, revisionUsed, publishUsed: count('publish_used') ?? 0, connected: status?.connected === true, limits }
})

/** Free carousels left for a user without a paid period, or null for a paying user. */
export async function trialCredits(userId: string): Promise<number | null> {
  const status = await trialStatus(userId)
  return status && Math.max(0, status.contentLimit - status.contentUsed)
}

/** Scripts Buat still writes for a free user, or null for a paying one. */
export async function trialScripts(userId: string): Promise<number | null> {
  const status = await trialStatus(userId)
  if (!status) return null
  const row = unwrap(await db().from('trial_usage').select('used').eq('user_id', userId).eq('task', 'script').maybeSingle()) as { used: number } | null
  return Math.max(0, trialScriptLimit(status) - (row?.used ?? 0))
}

export const quotaSpentMessage = (period: Period) =>
  `Kuota AI periode ini tidak cukup. Kuota baru mulai ${formatShortDate(period.end)}, atau perpanjang di halaman Langganan.`

/** All trial users together reached the day's cap (app_settings.trial_daily_contents); this user's own posts are still there. */
export const TRIAL_FULL_MESSAGE = 'Konten gratis untuk hari ini sedang penuh karena banyak yang membuat. Jatahmu tidak berkurang, coba lagi besok.'

/** Longer than any request with its retries; what a killed worker or web request held is given back after this. */
const STALE_HOLD_MS = 60 * 60_000

/** Gives back credits still held by requests that can no longer finish, and tells how many holds that were. */
export async function releaseStaleCredits(now = Date.now()): Promise<number> {
  const rows = unwrap(
    await db().from('credit_reservations').update({ status: 'released' })
      .eq('status', 'reserved').lt('created_at', new Date(now - STALE_HOLD_MS).toISOString()).select('id'),
  ) as { id: string }[]
  return rows.length
}

async function logGeneration(row: GenerationLog): Promise<void> {
  try {
    unwrap(await db().from('ai_generations').insert(row))
  } catch (error) {
    // The owner still gets the answer; only the usage log misses a row.
    console.error('[ai] gagal mencatat permintaan:', describeError(error))
  }
}

interface LogOptions<T> {
  /** Defaults to the admin's text model (textModel()). */
  model?: string
  /** What the log keeps of the result; an image would bloat the table. */
  logOutput?: (result: T) => unknown
  /** Defaults to TASK_CREDITS[task]; a new post's cost depends on its slides (contentCost). */
  cost?: number
  /** Image/photo count for a price calculated from the current tariff. */
  units?: number
  /** An admin's own request: no subscription or credits needed, and it costs nothing. */
  unmetered?: boolean
  /** The trial's counter when it isn't the task's own (TRIAL_COUNTED). */
  counter?: TrialCounter
  /** What the request holds, before it starts, so a job whose worker dies can give it back (claim_slide_edit). */
  onReserved?: (held: { reservation: string | null; trialUse: string | null }) => Promise<void>
}

/**
 * Locks the tariff at request start, reserves credits, and logs the result.
 * `ask` includes the writes that make the result usable; failure releases its reservation.
 * Reserve atomically before starting; the reservation is the authoritative charge even if audit logging fails.
 */
export async function runLogged<T>(
  userId: string,
  task: LoggedTask,
  input: unknown,
  ask: () => Promise<T>,
  options: LogOptions<T> = {},
): Promise<T> {
  const model = options.model ?? (await textModel())
  const rates = options.unmetered ? null : (await getBillingCatalog()).catalog.rates
  let cost = options.unmetered ? 0 : (options.cost ?? (task === 'content' && options.units !== undefined
    ? rates!.content + options.units * rates!.image
    : rates![task] * (options.units ?? 1)))
  if (!Number.isSafeInteger(cost) || cost < 0) throw new Error('Biaya kredit tidak valid.')
  let reservation: string | null = null
  const period = options.unmetered ? null : await getCurrentPeriod(userId)
  let trialUse: string | null = null
  if (!options.unmetered && !period) {
    // The trial. The new-account fill (`cost: 0`) is free for everyone; a counted task takes one of its uses; the
    // rest has a fixed price from the content allowance, which the database decides.
    const counter = options.cost === 0 ? undefined : options.counter ?? TRIAL_COUNTED[task]
    const price = options.cost === 0 || counter ? 0 : TRIAL_TASKS[task]
    if (price === undefined) throw new TrialLimitError()
    cost = price
    if (counter) {
      const status = counter === 'script' ? await trialStatus(userId) : null
      const limit = counter === 'script' ? (status ? trialScriptLimit(status) : 0) : (await trialLimits())[counter]
      const reserved = unwrap(await db().rpc('reserve_trial_use', { p_user_id: userId, p_task: counter, p_limit: limit }))
      if (reserved !== true) throw counter === 'script' && limit > 0 ? new ScriptLimitError() : new TrialLimitError()
      trialUse = counter
    }
    if (cost > 0) {
      reservation = unwrap(await db().rpc('reserve_trial_credits', { p_user: userId, p_allowance: cost, p_cost: cost })) as string | null
      if (!reservation) {
        const status = await trialStatus(userId)
        throw status && status.contentUsed < status.contentLimit ? new AiLimitError(TRIAL_FULL_MESSAGE) : new TrialLimitError()
      }
    }
  } else if (period) {
    const [plan, used] = await Promise.all([period.plan ?? getPlan(), creditsUsed(userId, period.start)])
    if (cost > plan.credits - used) throw new AiLimitError(quotaSpentMessage(period))
    if (cost > 0) {
      reservation = unwrap(await db().rpc('reserve_ai_credits', {
        p_user: userId, p_since: period.start.toISOString(), p_until: period.end.toISOString(), p_allowance: plan.credits, p_cost: cost,
      })) as string | null
      if (!reservation) throw new AiLimitError(quotaSpentMessage(period))
    }
  }

  const startedAt = Date.now()
  const log = (result: Pick<GenerationLog, 'output' | 'status' | 'error' | 'credits'>) =>
    logGeneration({ user_id: userId, reservation_id: reservation, task, input, model, duration_ms: Date.now() - startedAt, ...result })

  let result: T
  try {
    if (options.onReserved && (reservation || trialUse)) await options.onReserved({ reservation, trialUse })
    result = await ask()
  } catch (error) {
    if (reservation) unwrap(await db().rpc('settle_ai_credits', { p_id: reservation, p_user: userId, p_success: false }))
    if (trialUse) unwrap(await db().rpc('release_trial_use', { p_user_id: userId, p_task: trialUse }))
    await log({ output: null, status: 'failed', error: describeError(error), credits: 0 })
    throw error
  }
  if (reservation) unwrap(await db().rpc('settle_ai_credits', { p_id: reservation, p_user: userId, p_success: true }))
  const output = options.logOutput ? options.logOutput(result) : result
  await log({ output, status: 'ok', error: null, credits: cost })
  return result
}

/** The brand kit's text for a prompt. One that fails to load leaves the content unbranded instead of failing it. */
export async function loadBrandContext(userId: string): Promise<BrandContext | null> {
  try {
    return await getBrandContext(userId)
  } catch (error) {
    console.error('[ai] brand kit gagal dimuat, lanjut tanpa brand:', describeError(error))
    return null
  }
}

/** Account-pinned form for requests that may outlive a connection switch. */
export async function loadAccountBrandContext(userId: string, accountId: string): Promise<BrandContext | null> {
  try {
    return await getAccountBrandContext(userId, accountId)
  } catch (error) {
    console.error('[ai] brand kit akun gagal dimuat, lanjut tanpa brand:', describeError(error))
    return null
  }
}

function routerErrorMessage(status: number): string {
  if (status === 0) return 'Layanan AI tidak bisa dihubungi atau terlalu lama menjawab. Coba lagi.'
  if (status === 200) return 'AI tidak memberi jawaban. Coba lagi.'
  // nginx in front of 9Router answers this above client_max_body_size (1 MB by default).
  if (status === 413) return 'Gambar yang dikirim terlalu besar. Kurangi atau perkecil gambarnya.'
  if (status === 429) return 'AI sedang padat. Coba lagi beberapa menit lagi. Kuota Anda tidak berkurang.'
  return 'Layanan AI sedang bermasalah. Coba lagi nanti.'
}

/** Owner-facing text for anything a text AI request throws. What exactly went wrong stays in the server log. */
export function aiErrorMessage(error: unknown): string {
  if (error instanceof AiLimitError) return error.message
  if (error instanceof AiOutputError) return 'Jawaban AI tidak bisa dibaca. Coba lagi.'
  if (error instanceof PictureUnreadable) return PICTURE_UNREADABLE
  if (error instanceof RouterApiError) return routerErrorMessage(error.status)
  return 'Ada gangguan di server kami. Coba lagi beberapa menit lagi.'
}
