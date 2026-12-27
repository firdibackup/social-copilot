import 'server-only'
import type { AccountScope } from '@/lib/auth'
import { db, unwrap } from '@/lib/supabase'

/** The newest video project a Reels of each story waits, runs or is ready in, so its card opens that one instead of paying twice. */
export async function reelsMade({ userId, accountId }: AccountScope, trendIds: readonly string[]): Promise<Record<string, string>> {
  if (!trendIds.length) return {}
  const rows = unwrap(await db().from('video_jobs').select('project_id, trend:payload->>trendId').eq('user_id', userId).eq('account_id', accountId)
    .eq('kind', 'reel').in('status', ['pending', 'running', 'ready']).not('project_id', 'is', null).in('payload->>trendId', [...trendIds])
    .order('created_at')) as { project_id: string; trend: string }[]
  return Object.fromEntries(rows.map((row) => [row.trend, row.project_id]))
}
