import 'server-only'
import { db, unwrap } from './supabase'
import { loadVideoAssets } from './video/media'
import { everyTracks } from './video/nested'
import { isVideoSite } from './video/options'
import { docAssetIds } from './video/timeline'
import { parseVideoDoc } from './video/validate'

/**
 * What TikTok's content sharing guidelines forbid an app to send, whatever its owner chose: a picture on which the app
 * put a logo, and film taken from another platform. TikTok may delete such a post or close the account.
 */
export type TikTokContentProblem = 'logo' | 'not_original'

/** Why TikTok would refuse what this post shows, or null. */
export async function postContentProblem(userId: string, postId: string): Promise<TikTokContentProblem | null> {
  const reel = unwrap(
    await db().from('post_videos').select('project_id').eq('user_id', userId).eq('post_id', postId).maybeSingle(),
  ) as { project_id: string | null } | null
  if (reel) return reel.project_id ? projectContentProblem(userId, reel.project_id) : null
  return (await hasStampedLogo(userId, postId)) ? 'logo' : null
}

/** The same for a video that has no post yet. */
export async function projectContentProblem(userId: string, projectId: string): Promise<TikTokContentProblem | null> {
  const row = unwrap(
    await db().from('video_projects').select('doc').eq('user_id', userId).eq('id', projectId).maybeSingle(),
  ) as { doc: unknown } | null
  if (!row) return null
  const doc = parseVideoDoc(row.doc)
  const { files } = await loadVideoAssets(userId, docAssetIds(doc))
  const sources = [
    ...everyTracks(doc).flatMap(({ clips }) => clips.map((clip) => clip.sourceUrl)),
    ...files.map((file) => file.source_url),
  ]
  return sources.some((source) => source && URL.canParse(source) && isVideoSite(new URL(source).hostname)) ? 'not_original' : null
}

/** A slide whose layers were edited is a new picture; the one it was made from tells whether it got a logo. */
async function hasStampedLogo(userId: string, postId: string): Promise<boolean> {
  const shown = (
    unwrap(await db().from('post_media').select('asset_id').eq('post_id', postId)) as { asset_id: string }[]
  ).map((photo) => photo.asset_id)
  if (shown.length === 0) return false
  const edited = unwrap(
    await db().from('slide_layers').select('original_asset_id').eq('user_id', userId).in('asset_id', shown),
  ) as { original_asset_id: string | null }[]
  const stamped = unwrap(
    await db()
      .from('post_slides')
      .select('id')
      .eq('user_id', userId)
      .eq('include_logo', true)
      .in('asset_id', [...shown, ...edited.flatMap((layer) => layer.original_asset_id ?? [])])
      .limit(1),
  ) as unknown[]
  return stamped.length > 0
}
