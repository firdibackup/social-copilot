import 'server-only'
import type { AccountScope } from '../auth'
import { db, unwrap } from '../supabase'
import { answered, VideoError } from './error'
import { videoMediaByIds } from './media'
import { mediaAssetIds } from './nested'
import type { SavedComponent, VideoMedia } from './options'
import { InvalidVideoDoc, parseComponent } from './validate'

/** The components an account keeps, newest first, and the files they show. */
export async function listComponents({ userId, accountId }: AccountScope): Promise<{ components: SavedComponent[]; media: VideoMedia[] }> {
  const rows = unwrap(await db().from('video_components').select('id, name, media').eq('user_id', userId).eq('account_id', accountId)
    .order('created_at', { ascending: false }).limit(100)) as { id: string; name: string; media: unknown }[]
  // One that can't be read is left out and never takes the others along.
  const components = rows.flatMap(({ id, name, media }) => {
    try {
      return [{ id, name, media: parseComponent(media) }]
    } catch (error) {
      if (!(error instanceof InvalidVideoDoc)) throw error
      console.error(`[video] komponen ${id} tidak terbaca: ${error.path}`)
      return []
    }
  })
  return { components, media: await videoMediaByIds(userId, [...new Set(components.flatMap(({ media }) => mediaAssetIds(media)))]) }
}

export async function saveComponent({ userId, accountId }: AccountScope, name: string, value: unknown): Promise<string> {
  const media = parseComponent(value)
  const called = name.replace(/\s+/g, ' ').trim().slice(0, 60)
  if (!called) throw new VideoError('invalid_doc')
  return answered(await db().rpc('save_video_component', {
    p_user_id: userId, p_account_id: accountId, p_name: called, p_component: { ...media, name: called }, p_media: [...new Set(mediaAssetIds(media))],
  })) as string
}

export async function deleteComponent({ userId, accountId }: AccountScope, id: string): Promise<void> {
  const rows = unwrap(await db().from('video_components').delete().eq('id', id).eq('user_id', userId).eq('account_id', accountId).select('id')) as unknown[]
  if (!rows.length) throw new VideoError('component_missing')
}
