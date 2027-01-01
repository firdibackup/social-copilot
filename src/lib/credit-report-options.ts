/**
 * The owner's credit report on Telegram, five times a day: every image channel's state and credits left, and the text
 * AI accounts, from what the worker already reads each minute for Admin › Saluran gambar. Pure; `credit-report.ts` sends it.
 */
import { allKeysDown, keyLine, type ApifyKeyInfo } from './apify-key-options'
import { formatShortDateTime, formatTime } from './format'
import { geminiImagesLeft, type GeminiUsage } from './gemini-usage-options'
import type { ChannelConfig, ChannelErrorKind, ImageChannel } from './image-channel-options'
import type { ChannelOverview } from './image-channel-status'
import { estimateImages, estimateProvider, type QuotaAccount, type QuotaProvider, type QuotaSnapshot } from './router-quota-options'

/** WIB hours the report goes out: every 4 hours from the morning. */
export const REPORT_HOURS_WIB = [7, 11, 15, 19, 23] as const
/** A slot is still sent this long after its hour, so a worker restarted then doesn't skip it. */
const SLOT_GRACE_MS = 10 * 60_000
/** The worker reads every minute; older than this means it stopped reading. */
const STALE_MS = 20 * 60_000
const HOUR = 3_600_000
const WIB_OFFSET_MS = 7 * HOUR

/** The report slot to send at `now`, or null when none is due (already sent as `lastSent`, or its hour is too long ago). */
export function dueReportSlot(now: number, lastSent: string | null): { key: string; number: number } | null {
  const wib = new Date(now + WIB_OFFSET_MS)
  const hour = [...REPORT_HOURS_WIB].reverse().find((candidate) => candidate <= wib.getUTCHours())
  if (hour === undefined) return null
  const start = Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate(), hour) - WIB_OFFSET_MS
  const key = `${wib.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}`
  if (key === lastSent || now - start > SLOT_GRACE_MS) return null
  return { key, number: REPORT_HOURS_WIB.indexOf(hour) + 1 }
}

export interface CreditReportInput {
  now: Date
  /** e.g. "laporan 2 dari 5". */
  label: string
  config: ChannelConfig
  overview: Record<ImageChannel, ChannelOverview> | null
  quota: QuotaSnapshot | null
  gemini: GeminiUsage | null
  /** Admin › Apify's keys; null when unread, an empty list when none is saved. */
  apify?: ApifyKeyInfo[] | null
}

const NAMES: Record<ImageChannel, string> = { gemini_vps: 'Google Gemini VPS', antigravity: 'Antigravity 9Router', chatgpt: 'ChatGPT 9Router' }
const PROVIDERS: Record<Exclude<ImageChannel, 'gemini_vps'>, QuotaProvider> = { antigravity: 'antigravity', chatgpt: 'codex' }
const KINDS: Record<ChannelErrorKind, string> = {
  cookie_kosong: 'Belum masuk ke akun Google',
  cookie_ditolak: 'Google menolak sesi',
  limit_habis: 'Limit habis',
  ip_diblokir: 'IP server diblokir Google',
  tanpa_gambar: 'Gemini menjawab tanpa gambar',
  mati: 'Server tidak menjawab',
  belum_dipasang: 'Belum dipasang',
  lainnya: 'Kesalahan lain',
}

const number = (value: number) => Math.round(value).toLocaleString('id-ID')
const percent = (value: number) => `${Math.round(value)}%`

/** "14.22" today, else "27 Des, 07.00". */
function when(iso: string, now: Date): string {
  const date = new Date(iso)
  const day = (time: Date) => new Date(time.getTime() + WIB_OFFSET_MS).toISOString().slice(0, 10)
  return day(date) === day(now) ? formatTime(date) : formatShortDateTime(date)
}

function windowLabel(key: string): string {
  if (key.startsWith('session')) return '5 jam'
  if (key.startsWith('weekly') || /image/i.test(key)) return 'mingguan'
  if (/fable/i.test(key)) return 'Fable'
  return key
}

function stateLine(channel: ImageChannel, input: CreditReportInput): string {
  const head = `${input.config.order.indexOf(channel) + 1}. ${NAMES[channel]}`
  if (!input.config.enabled[channel]) return `${head} ⚪ Nonaktif`
  const status = input.overview?.[channel].status
  if (!status) return `${head} ⚪ Belum ada status`
  if (status.state === 'sehat') return `${head} 🟢 Sehat`
  const until = status.until ? `, sampai ${when(status.until, input.now)}` : ''
  return `${head} 🔴 ${KINDS[status.errorKind ?? 'lainnya']}${until}`
}

function usageLine(channel: ImageChannel, input: CreditReportInput): string[] {
  const usage = input.overview?.[channel].usage
  if (!usage) return []
  return [`   Dibuat: ${usage.last5h} (5 jam) · ${usage.last24h} (24 jam) · gagal ${usage.failed24h} (24 jam)`]
}

function geminiLines(input: CreditReportInput): { lines: string[]; images: number | null } {
  const usage = input.gemini
  if (!usage) return { lines: ['   Kredit belum terbaca'], images: null }
  const lines = usage.windows.map((window) => {
    const of = window.total ? ` dari ${number(window.total)}` : ''
    const reset = window.resetAt ? ` (pulih ${when(window.resetAt, input.now)})` : ''
    return `   Kredit ${window.key === '5h' ? '5 jam' : 'mingguan'}: ${number(window.remaining)}${of}${reset}`
  })
  const left = geminiImagesLeft(usage)
  lines.push(`   Cukup ± ${number(left.images)} gambar (± ${number(usage.perImage)} kredit/gambar${left.rough ? ', perkiraan awal' : ''})`)
  return { lines, images: left.images }
}

function accountLine(account: QuotaAccount, now: Date): string {
  if (!account.available) return `   Akun ${account.number}: tidak terbaca`
  const windows = account.windows.map((window) => `${windowLabel(window.key)} ${percent(window.remaining)}`).join(' · ')
  const empty = account.windows.find((window) => window.remaining <= 0 && window.resetAt)
  const estimate = estimateImages(account)
  const images = account.provider === 'claude' ? '' : estimate.images === null ? ' · estimasi menyusul' : ` · ± ${number(estimate.images)} gambar`
  return `   Akun ${account.number}: ${windows}${images}${empty?.resetAt ? ` (pulih ${when(empty.resetAt, now)})` : ''}`
}

function routerLines(provider: QuotaProvider, input: CreditReportInput): { lines: string[]; images: number | null } {
  const accounts = input.quota?.accounts.filter((account) => account.provider === provider) ?? []
  if (accounts.length === 0) return { lines: ['   Kuota belum terbaca'], images: null }
  const total = estimateProvider(accounts)
  const lines = accounts.map((account) => accountLine(account, input.now))
  if (total.images !== null) lines.push(`   Total ± ${number(total.images)} gambar dari ${total.accounts} akun`)
  return { lines, images: total.images }
}

/** Plain text, unlike the payment notices: a header with the time, a summary, then one block per channel. */
export function creditReportMessage(input: CreditReportInput): string {
  const now = input.now.getTime()
  const blocks: string[][] = []
  const warnings: string[] = []
  let images = 0
  let unknown = false
  for (const channel of input.config.order) {
    const { lines, images: left } = !input.config.enabled[channel]
      ? { lines: [], images: 0 }
      : channel === 'gemini_vps' ? geminiLines(input) : routerLines(PROVIDERS[channel], input)
    blocks.push([stateLine(channel, input), ...lines, ...(input.config.enabled[channel] ? usageLine(channel, input) : [])])
    if (left === null) unknown = true
    else images += left
  }
  const claude = input.quota?.accounts.filter((account) => account.provider === 'claude') ?? []
  if (claude.length > 0) blocks.push(['Teks AI (Claude 9Router)', ...claude.map((account) => accountLine(account, input.now))])

  if (input.apify === null) blocks.push(['Apify (scraper Instagram)', '   Kunci belum terbaca'])
  else if (input.apify?.length) {
    blocks.push(['Apify (scraper Instagram)', ...input.apify.map((key) => `   ${keyLine(key, (iso) => when(iso, input.now))}`)])
    if (allKeysDown(input.apify, now)) warnings.push('Semua kunci Apify tidak bisa dipakai: ganti atau tambah kunci di Admin › Apify')
  }

  if (!input.quota) warnings.push('Kuota 9Router belum pernah terbaca')
  else if (now - Date.parse(input.quota.checkedAt) > STALE_MS) warnings.push(`Kuota 9Router terakhir terbaca ${when(input.quota.checkedAt, input.now)}: worker mungkin berhenti membaca`)
  if (input.config.enabled.gemini_vps && input.gemini && now - Date.parse(input.gemini.checkedAt) > STALE_MS) {
    warnings.push(`Kredit Google Gemini VPS terakhir terbaca ${when(input.gemini.checkedAt, input.now)}`)
  }
  const unread = (input.quota?.accounts ?? []).filter((account) => !account.available)
  if (unread.length > 0) warnings.push(`Akun tidak terbaca: ${unread.map((account) => `${account.provider === 'codex' ? 'ChatGPT' : account.provider === 'claude' ? 'Claude' : 'Antigravity'} ${account.number}`).join(', ')}`)

  return [
    '📊 LAPORAN KREDIT SALURAN GAMBAR',
    `${formatShortDateTime(input.now)} WIB · ${input.label}`,
    '',
    `Sisa semua saluran: ± ${number(images)} gambar${unknown ? ' (ada yang belum terhitung)' : ''}`,
    `Mode: ${input.config.mode === 'prioritas' ? 'Prioritas' : 'Round robin'}`,
    ...blocks.flatMap((block) => ['', ...block]),
    ...(warnings.length > 0 ? ['', '⚠️ Perlu dicek', ...warnings.map((warning) => `- ${warning}`)] : []),
    '',
    `Jadwal: ${REPORT_HOURS_WIB.map((hour) => `${String(hour).padStart(2, '0')}.00`).join(', ')} WIB`,
  ].join('\n')
}
