import 'server-only'
import type { AccountScope } from '@/lib/auth'
import { db, unwrap } from '@/lib/supabase'

// Far more Reels than an account makes while its stories are still listed.
const NEWEST = 500

/**
 * The newest video project a Reels of each story, or its script, waits, runs or is ready in, so its card opens that one instead of
 * paying twice. Not filtered by story: the ids of the 500 listed ones make an address the database gateway refuses.
 */
export async function reelsMade({ userId, accountId }: AccountScope): Promise<Record<string, string>> {
  const rows = unwrap(await db().from('video_jobs').select('project_id, trend:payload->>trendId').eq('user_id', userId).eq('account_id', accountId)
    .in('kind', ['script', 'reel']).in('status', ['pending', 'running', 'ready']).not('project_id', 'is', null)
    .order('created_at', { ascending: false }).limit(NEWEST)) as { project_id: string; trend: string }[]
  return Object.fromEntries(rows.toReversed().map((row) => [row.trend, row.project_id]))
}
