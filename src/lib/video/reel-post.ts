import 'server-only'
import { createAsset, deleteAsset } from '../assets'
import type { AccountScope } from '../auth'
import { db, unwrap } from '../supabase'
import { COVER_SIZE } from './cover-design'
import { answered, VideoError } from './error'
import { loadVideoProject } from './projects'
import { signVideoPaths } from './storage'

/** A post that goes out as a Reel: its video sits in post_videos, its cover is the post's one photo. */

/** Null for a post of photos. */
export async function getPostVideoPath(postId: string): Promise<string | null> {
  const row = unwrap(await db().from('post_videos').select('storage_path').eq('post_id', postId).maybeSingle()) as { storage_path: string } | null
  return row?.storage_path ?? null
}

/** The editor's note on a Reel: its video project, null once that is deleted, and the video itself. Null for a post of photos. */
export async function getPostReel(userId: string, postId: string): Promise<{ projectId: string | null; url: string | null; seconds: number } | null> {
  const row = unwrap(await db().from('post_videos').select('project_id, storage_path, duration_ms').eq('user_id', userId).eq('post_id', postId).maybeSingle()) as { project_id: string | null; storage_path: string; duration_ms: number } | null
  return row && { projectId: row.project_id, url: (await signVideoPaths([row.storage_path])).get(row.storage_path) ?? null, seconds: row.duration_ms / 1000 }
}

/** Puts the project's last render in a draft post, the one it already has when there is one. Nothing is scheduled here. */
export async function saveReelPost(scope: AccountScope, projectId: string, caption: string): Promise<string> {
  const { userId, accountId } = scope
  const { render, cover: made } = await loadVideoProject(scope, projectId)
  if (!render) throw new VideoError('not_rendered')
  // The cover made from a template; without one, the frame the owner picked at the export.
  const picture = made ? { path: made.path, ...COVER_SIZE } : { path: render.coverPath, width: render.width, height: render.height }
  const url = (await signVideoPaths([picture.path])).get(picture.path)
  if (!url) throw new VideoError('not_rendered')
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`Supabase Storage: ${response.status}`)
  const before = unwrap(await db().from('post_videos').select('posts(status, post_media(asset_id))').eq('user_id', userId).eq('project_id', projectId)) as unknown as
    { posts: { status: string; post_media: { asset_id: string }[] } | null }[]
  const cover = await createAsset(userId, await response.blob(), picture.width, picture.height, { accountId, origin: 'ai' })
  let postId: string
  try {
    postId = answered(await db().rpc('save_reel_post', { p_user_id: userId, p_account_id: accountId, p_project_id: projectId, p_cover: cover.id, p_caption: caption })) as string
  } catch (error) {
    await deleteAsset(userId, cover.id).catch(() => undefined)
    throw error
  }
  // The draft's last cover has no use any more; one that still has is kept by the database.
  const old = before.flatMap(({ posts }) => posts && posts.status !== 'published' ? posts.post_media.map((photo) => photo.asset_id) : [])
  await Promise.all(old.map((id) => deleteAsset(userId, id).catch(() => undefined)))
  return postId
}
