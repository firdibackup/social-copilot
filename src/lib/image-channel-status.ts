import 'server-only'
import { ConfigError, describeError } from './errors'
import { IMAGE_CHANNELS, quotaMayReplace, skipUntil, type ChannelErrorKind, type ChannelFailure, type ImageChannel, type RouterChannel } from './image-channel-options'
import { providerQuota, type QuotaProvider, type QuotaSnapshot } from './router-quota-options'
import { db, unwrap } from './supabase'

/** Until when this process leaves a channel out after a failure; an image it draws later, or a new cookie, clears it. */
const skipped = new Map<ImageChannel, { until: string; kind: ChannelErrorKind }>()

/** Why and until when this process leaves the channel out, or null. */
export function channelSkip(channel: ImageChannel, now = Date.now()): { until: string; kind: ChannelErrorKind } | null {
  const skip = skipped.get(channel)
  return skip !== undefined && Date.parse(skip.until) > now ? skip : null
}

export function clearChannelSkip(channel: ImageChannel): void {
  skipped.delete(channel)
}

/** Status and usage go to the database for the admin page only, so a write that fails never fails the image. */
async function quietly(write: () => PromiseLike<unknown>): Promise<void> {
  try {
    await write()
  } catch (error) {
    if (!(error instanceof ConfigError)) console.warn('[saluran-gambar] status gagal disimpan:', describeError(error))
  }
}

/** `counted` false for a health check, which drew no image. */
export async function recordChannelSuccess(channel: ImageChannel, counted = true): Promise<void> {
  skipped.delete(channel)
  await quietly(async () => {
    if (counted) unwrap(await db().from('image_channel_uses').insert({ channel, ok: true }))
    unwrap(
      await db()
        .from('image_channel_status')
        .upsert({ channel, state: 'sehat', error_kind: null, error_detail: null, until: null, updated_at: new Date().toISOString() }),
    )
  })
}

/** `detail` is the provider's own text, kept short; it never carries a cookie or a key. */
export async function recordChannelFailure(channel: ImageChannel, failure: ChannelFailure, detail: string, counted = true): Promise<void> {
  const until = skipUntil(failure)
  if (until) skipped.set(channel, { until, kind: failure.kind })
  await quietly(async () => {
    if (counted) unwrap(await db().from('image_channel_uses').insert({ channel, ok: false, error_kind: failure.kind }))
    unwrap(
      await db()
        .from('image_channel_status')
        .upsert({ channel, state: 'gagal', error_kind: failure.kind, error_detail: detail.slice(0, 500), until: failure.until ?? null, updated_at: new Date().toISOString() }),
    )
  })
}

export interface ChannelStatus {
  state: 'sehat' | 'gagal'
  errorKind: ChannelErrorKind | null
  errorDetail: string | null
  until: string | null
  updatedAt: string
}

export interface ChannelUsage {
  /** Images drawn in the last 5 hours (Gemini's usage window), 24 hours and 7 days, and failed tries in 24 hours. */
  last5h: number
  last24h: number
  last7d: number
  failed24h: number
}

export interface ChannelOverview {
  status: ChannelStatus | null
  usage: ChannelUsage
}

const HOUR = 3_600_000

/** What Admin › Saluran gambar shows per channel. Throws when the migration hasn't run. */
export async function readChannelOverview(now = Date.now()): Promise<Record<ImageChannel, ChannelOverview>> {
  const rows = unwrap(await db().from('image_channel_status').select('channel, state, error_kind, error_detail, until, updated_at')) as {
    channel: ImageChannel
    state: 'sehat' | 'gagal'
    error_kind: ChannelErrorKind | null
    error_detail: string | null
    until: string | null
    updated_at: string
  }[]
  const count = async (channel: ImageChannel, ok: boolean, hours: number) => {
    const { count: total, error } = await db()
      .from('image_channel_uses')
      .select('id', { count: 'exact', head: true })
      .eq('channel', channel)
      .eq('ok', ok)
      .gte('created_at', new Date(now - hours * HOUR).toISOString())
    if (error) throw error
    return total ?? 0
  }
  const entries = await Promise.all(
    IMAGE_CHANNELS.map(async (channel): Promise<[ImageChannel, ChannelOverview]> => {
      const row = rows.find((candidate) => candidate.channel === channel)
      const [last5h, last24h, last7d, failed24h] = await Promise.all([count(channel, true, 5), count(channel, true, 24), count(channel, true, 168), count(channel, false, 24)])
      return [
        channel,
        {
          status: row ? { state: row.state, errorKind: row.error_kind, errorDetail: row.error_detail, until: row.until, updatedAt: row.updated_at } : null,
          usage: { last5h, last24h, last7d, failed24h },
        },
      ]
    }),
  )
  return Object.fromEntries(entries) as Record<ImageChannel, ChannelOverview>
}

/** Images the channel drew from `since` up to `until`. */
export async function countChannelImages(channel: ImageChannel, since: string, until: string): Promise<number> {
  const { count, error } = await db()
    .from('image_channel_uses')
    .select('id', { count: 'exact', head: true })
    .eq('channel', channel)
    .eq('ok', true)
    .gte('created_at', since)
    .lt('created_at', until)
  if (error) throw error
  return count ?? 0
}

/** One channel's last status, without the usage counts; null before its first. */
export async function readChannelStatus(channel: ImageChannel): Promise<ChannelStatus | null> {
  const row = unwrap(
    await db().from('image_channel_status').select('state, error_kind, error_detail, until, updated_at').eq('channel', channel).maybeSingle(),
  ) as { state: 'sehat' | 'gagal'; error_kind: ChannelErrorKind | null; error_detail: string | null; until: string | null; updated_at: string } | null
  return row && { state: row.state, errorKind: row.error_kind, errorDetail: row.error_detail, until: row.until, updatedAt: row.updated_at }
}

/** Usage rows older than 30 days. */
export async function pruneChannelUses(now = Date.now()): Promise<void> {
  unwrap(await db().from('image_channel_uses').delete().lt('created_at', new Date(now - 30 * 24 * HOUR).toISOString()))
}

const ROUTER_PROVIDERS: [RouterChannel, QuotaProvider][] = [
  ['antigravity', 'antigravity'],
  ['chatgpt', 'codex'],
]

/**
 * The worker's minute check of the 9Router channels, drawing nothing: from the quota snapshot it just read, a channel
 * with quota left on any account is marked healthy and asked again at once, and one spent on every account is left out
 * until the first account recovers. A status newer than the reading, or another failure under 15 minutes old, stays.
 */
export async function applyRouterQuota(snapshot: QuotaSnapshot): Promise<void> {
  for (const [channel, provider] of ROUTER_PROVIDERS) {
    const quota = providerQuota(snapshot.accounts, provider)
    if (!quota || !quotaMayReplace(await readChannelStatus(channel), snapshot.checkedAt)) continue
    if (quota.open) await recordChannelSuccess(channel, false)
    else await recordChannelFailure(channel, { kind: 'limit_habis', until: quota.until }, 'Dasbor 9Router: kuota semua akun saluran ini habis', false)
  }
}
