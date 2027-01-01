import 'server-only'
import { getAppSettings } from '../app-settings'
import type { AccountScope } from '../auth'
import type { Locale } from '@/i18n/locale-config'
import { db, unwrap } from '../supabase'
import { allowsId, narrower } from './access'
import { VideoError } from './error'
import { createVideoAsset, videoMediaByIds } from './media'
import type { StockItem, VideoMedia } from './options'
import { stockFiles, type StockEntry } from './stock-files'
import library from './stock-library.json'
import { signVideoPaths } from './storage'

/**
 * The owner's pack of sound effects and moving backgrounds. The list lies in stock-library.json, the files once in the
 * video bucket (scripts/video-stock.mts); an account only gets a row pointing at them when it uses one.
 */
const STOCK = library as readonly StockEntry[]

/** Clips from films, games and songs are among these: only admins and test accounts, whatever the switch says. */
const TEST_ONLY: ReadonlySet<string> = new Set(['komedi'])

/** What this user may take, as Admin › Pengaturan › Editor video says: nobody, admins and test accounts, or everyone. */
async function openStock(userId: string): Promise<readonly StockEntry[]> {
  const { videoAccess, stockAccess } = await getAppSettings()
  const access = narrower(videoAccess, stockAccess)
  if (!(await allowsId(access, userId))) return []
  return access === 'test' || await allowsId('test', userId) ? STOCK : STOCK.filter(({ group }) => !TEST_ONLY.has(group))
}

export async function canUseStock(userId: string): Promise<boolean> {
  return (await openStock(userId)).length > 0
}

export async function listStock(userId: string, locale: Locale): Promise<StockItem[]> {
  const open = await openStock(userId)
  const urls = await signVideoPaths(open.flatMap((entry) => { const { file, proxy, poster } = stockFiles(entry); return [proxy ?? file, poster] }))
  return open.map((entry) => {
    const { file, proxy, poster } = stockFiles(entry)
    return {
      id: entry.id, kind: entry.kind, group: entry.group, title: entry.title[locale], durationMs: entry.durationMs,
      previewUrl: urls.get(proxy ?? file) ?? null, posterUrl: poster && (urls.get(poster) ?? null),
    }
  })
}

/** The account's file for one of them, made the first time it is used; the file itself is shared. */
export async function takeStock(scope: AccountScope, id: string, locale: Locale): Promise<VideoMedia> {
  const entry = (await openStock(scope.userId)).find((one) => one.id === id)
  if (!entry) throw new VideoError('asset_missing')
  const { file, proxy, poster } = stockFiles(entry)
  const [known] = unwrap(await db().from('video_assets').select('id').eq('user_id', scope.userId).eq('account_id', scope.accountId)
    .eq('origin', 'stock').eq('storage_path', file).limit(1)) as { id: string }[]
  const [media] = await videoMediaByIds(scope.userId, [known?.id ?? await createVideoAsset(scope, {
    kind: entry.kind, origin: 'stock', title: entry.title[locale],
    file: {
      kind: entry.kind, storage_path: file, proxy_path: proxy, poster_path: poster, duration_ms: entry.durationMs, width: entry.width, height: entry.height,
      size_bytes: entry.bytes, has_audio: entry.kind === 'audio', waveform: entry.waveform,
    },
  })])
  if (!media) throw new VideoError('asset_missing')
  return media
}
