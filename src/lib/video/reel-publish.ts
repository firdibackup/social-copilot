import 'server-only'
import { getAppSettings } from '../app-settings'
import { db } from '../supabase'
import { allows } from './access'
import { getPostVideoPath } from './reel-post'

/** Whether this user's Reels may go to Instagram, by the switch in Admin › Pengaturan. The worker asks too, so it takes an id. */
export async function mayPublishReels(userId: string): Promise<boolean> {
  const { reelPublish } = await getAppSettings()
  if (reelPublish !== 'test') return reelPublish === 'all'
  const { data, error } = await db().auth.admin.getUserById(userId)
  if (error) throw new Error(`Supabase Auth: ${error.message}`)
  return allows(reelPublish, { id: userId, email: data.user.email ?? '' })
}

/** True for a post with a video whose owner may not send Reels to Instagram; a post of photos is never held. */
export const isReelHeld = async (userId: string, postId: string): Promise<boolean> =>
  Boolean(await getPostVideoPath(postId)) && !(await mayPublishReels(userId))
