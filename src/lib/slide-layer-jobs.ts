import 'server-only'
import idMessages from '../../messages/id/editor.json'
import { AiLimitError, runLogged } from './ai'
import { imageModel } from './app-settings'
import { magicLayerUnits } from './billing-options'
import { describeError } from './errors'
import { makeMagicLayers } from './magic-layers-run'
import { NoTextError } from './magic-layers'
import { getPost } from './posts'
import { finishAutoLayers, getSlideLayers, LayerError } from './slide-layers'
import { hasStorageRoom } from './storage-quota'
import { db, unwrap } from './supabase'

/**
 * Pisah ajaib made ahead. Each AI slide of a new post is queued once its image is in the post; the worker splits it
 * (text, pictures and the main object) so the owner's Pisah ajaib opens the editor at once. It is paid when it runs,
 * at the editor's price, and refunded when it fails; a trial or a spent quota is skipped, leaving the button as it was.
 */
export interface SlideLayerJob {
  asset_id: string
  user_id: string
  account_id: string
  post_id: string
}

type Outcome = { status: 'ready' | 'failed' | 'skipped'; error: string | null }

const EDITABLE = new Set(['draft', 'scheduled', 'failed', 'cancelled'])

/** Queues one slide image; a second call for the same image does nothing. */
export async function queueSlideLayers(job: SlideLayerJob): Promise<void> {
  unwrap(await db().from('slide_layer_jobs').upsert(job, { onConflict: 'asset_id', ignoreDuplicates: true }))
}

/** The worker has this slide waiting or in hand: Pisah ajaib waits for it instead of running (and charging) again. */
export async function autoLayersPending(userId: string, assetId: string): Promise<boolean> {
  const rows = unwrap(await db().from('slide_layer_jobs').select('asset_id').eq('user_id', userId).eq('asset_id', assetId)
    .in('status', ['pending', 'running']).limit(1)) as unknown[]
  return rows.length > 0
}

export async function claimSlideLayerJob(): Promise<SlideLayerJob | null> {
  const rows = unwrap(await db().rpc('claim_slide_layer_job')) as SlideLayerJob[] | null
  return rows?.[0] ?? null
}

export async function processSlideLayerJob(job: SlideLayerJob): Promise<void> {
  const outcome = await splitAhead(job)
  if (outcome.status === 'failed') console.error('[lapisan] pisah ajaib otomatis gagal:', outcome.error)
  unwrap(await db().from('slide_layer_jobs').update({ ...outcome, updated_at: new Date().toISOString() })
    .eq('asset_id', job.asset_id).eq('status', 'running'))
}

async function splitAhead({ asset_id: assetId, user_id: userId, account_id: accountId, post_id: postId }: SlideLayerJob): Promise<Outcome> {
  try {
    // Checked before runLogged charges anything.
    const post = await getPost(userId, postId, accountId)
    const media = post?.media.find((item) => item.assetId === assetId)
    if (!post || !media || !EDITABLE.has(post.status) || post.isLocked) return { status: 'skipped', error: 'Slide tidak bisa diubah lagi.' }
    if (await getSlideLayers(userId, assetId)) return { status: 'skipped', error: 'Slide sudah berlapis.' }
    if (!(await hasStorageRoom(userId))) return { status: 'skipped', error: 'Penyimpanan penuh.' }
    await runLogged(
      userId,
      'magic_layers',
      { postId, assetId, splitObject: true, auto: true },
      () => makeMagicLayers({
        userId, accountId, assetId, width: media.width, height: media.height, splitObject: true,
        labels: idMessages.layerActions.magicLabels,
        finish: (baseAssetId, doc) => finishAutoLayers(userId, { postId, assetId, baseAssetId, doc }),
      }),
      { model: await imageModel(), units: magicLayerUnits(true), logOutput: (split) => split.log },
    )
    return { status: 'ready', error: null }
  } catch (error) {
    // runLogged has refunded whatever it charged. A trial (no Pisah ajaib) or a spent quota just leaves the slide flat.
    if (error instanceof AiLimitError) return { status: 'skipped', error: error.message }
    if (error instanceof NoTextError) return { status: 'skipped', error: 'Tidak ada teks atau elemen.' }
    if (error instanceof LayerError) return { status: 'skipped', error: error.code }
    return { status: 'failed', error: describeError(error) }
  }
}
