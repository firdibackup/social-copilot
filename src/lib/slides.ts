import 'server-only'
import type { SlideRole } from './brand-options'
import { isImageFormat, type ImageFormat } from './image-options'
import { parseScene, type PhotoChanges } from './slide-photos'
import { db, unwrap } from './supabase'

export type SlideStatus = 'pending' | 'generating' | 'ready' | 'failed' | 'cancelled'

/** An AI slide: the prompt of its image and, until that image exists, its place in the generation queue. */
export interface SlideRecord {
  id: string
  postId: string
  position: number
  headline: string
  scene: string
  format: ImageFormat
  /** What the plan made it; null for a one-image post. */
  role: SlideRole | null
  /** The reference image it follows (see planReferenceImages). */
  referenceImageId: string | null
  /** The design template it follows when the account had no references (see planTemplates; ImageInput.example). */
  example: string | null
  /** The product groups the slide shows, main one first; retries keep them and an edit may change them. */
  productGroupIds: string[]
  /** The owner's photos it shows (the first line of its stored scene, slide-photos.ts). */
  photoIds: string[]
  /** What the AI changes in them, by photo id; the others are shown as they are. */
  photoChanges?: PhotoChanges
  includeLogo: boolean
  /** The owner's image this slide uses and what it does with it; null when it uses none. */
  attachmentPath: string | null
  attachmentNote: string
  status: SlideStatus
  error: string | null
}

interface SlideRow {
  lease?: string | null
  id: string
  post_id: string
  position: number
  headline: string
  scene: string
  format: string
  role: SlideRole | null
  reference_image_id: string | null
  example: string | null
  product_group_id: string | null
  /** Empty on rows from before a slide could show several products: product_group_id alone then. */
  product_group_ids: string[] | null
  include_logo: boolean
  attachment_path: string | null
  attachment_note: string
  status: SlideStatus
  error: string | null
  claimed_at: string | null
}

const COLUMNS =
  'id, post_id, position, headline, scene, format, role, reference_image_id, example, product_group_id, product_group_ids, include_logo, attachment_path, attachment_note, status, error, claimed_at'

/** A refusal from the slide functions. The message is safe to show to the owner. */
export class SlideError extends Error {
  override name = 'SlideError'
}

const REFUSALS: Record<string, string> = {
  post_locked: 'Post ini sedang atau mungkin sudah diterbitkan, jadi isinya tidak bisa diubah.',
  post_full: 'Post sudah berisi 10 foto. Hapus satu dulu.',
  slide_not_claimed: 'Slide sedang dibuat di tab lain atau sudah selesai.',
  slide_not_found: 'Slide tidak ditemukan. Muat ulang halaman.',
  invalid_media: 'Foto tidak ditemukan.',
}

/** Turns the SQL functions' `raise exception` codes into SlideErrors; anything else stays a database error. */
function check(error: { message: string } | null): void {
  if (!error) return
  const refusal = REFUSALS[error.message]
  throw refusal ? new SlideError(refusal) : new Error(`Supabase: ${error.message}`)
}

function toSlide(row: SlideRow): SlideRecord {
  return {
    id: row.id,
    postId: row.post_id,
    position: row.position,
    headline: row.headline,
    ...parseScene(row.scene),
    format: isImageFormat(row.format) ? row.format : '4:5',
    role: row.role,
    referenceImageId: row.reference_image_id,
    example: row.example,
    productGroupIds: row.product_group_ids?.length ? row.product_group_ids : row.product_group_id ? [row.product_group_id] : [],
    includeLogo: row.include_logo,
    attachmentPath: row.attachment_path,
    attachmentNote: row.attachment_note,
    status: row.status,
    error: row.error,
  }
}

/** Slides of a post whose image isn't in it yet: waiting, being made, or failed. In carousel order. */
export async function listUnfinishedSlides(userId: string, postId: string): Promise<SlideRecord[]> {
  const rows: SlideRow[] = unwrap(
    await db()
      .from('post_slides')
      .select(COLUMNS)
      .eq('user_id', userId)
      .eq('post_id', postId)
      .neq('status', 'ready')
      .order('position'),
  )
  return rows.map(toSlide)
}

/** The posts these slides belong to, each once. */
export async function postsOfSlides(userId: string, slideIds: string[]): Promise<string[]> {
  const rows = unwrap(await db().from('post_slides').select('post_id').eq('user_id', userId).in('id', slideIds)) as { post_id: string }[]
  return [...new Set(rows.map((row) => row.post_id))]
}

/** The finished slides of a post with a photo the AI changed for the owner ("Ubah dengan AI"). */
export async function listChangedPhotos(userId: string, postId: string): Promise<(SlideRecord & { assetId: string })[]> {
  const rows: (SlideRow & { asset_id: string })[] = unwrap(
    await db().from('post_slides').select(`${COLUMNS}, asset_id`).eq('user_id', userId).eq('post_id', postId).eq('status', 'ready')
      .not('asset_id', 'is', null).like('scene', '[foto]%[ubah]%'),
  )
  return rows.map((row) => ({ ...toSlide(row), assetId: row.asset_id })).filter((slide) => slide.photoChanges)
}

/** True while an image of the post is still to come, when saving the post's photos would race attach_slide. */
export async function hasSlidesInProgress(userId: string, postId: string): Promise<boolean> {
  const { count, error } = await db()
    .from('post_slides')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('post_id', postId)
    .in('status', ['pending', 'generating'])
  if (error || count === null) throw new Error(`Supabase: ${error?.message || 'jumlah slide tidak terbaca'}`)
  return count > 0
}

/** The prompt one of the user's images came from, newest first. Null for photos the owner uploaded. */
export async function findSlideByAsset(userId: string, assetId: string): Promise<SlideRecord | null> {
  const rows: SlideRow[] = unwrap(
    await db()
      .from('post_slides')
      .select(COLUMNS)
      .eq('user_id', userId)
      .eq('asset_id', assetId)
      .order('created_at', { ascending: false })
      .limit(1),
  )
  return rows[0] ? toSlide(rows[0]) : null
}

/**
 * The first of the post's photos (`assetIds`, in carousel order) that is a finished AI slide of `role`, leaving out
 * `exceptAssetId`: what other slides keep their look from. Null when none is made yet. Inner slides follow the first
 * inner slide (never the cover or CTA, which would lend their layout); pola slides follow the cover.
 */
export async function findSlideAsset(
  userId: string,
  postId: string,
  role: SlideRole,
  assetIds: string[],
  exceptAssetId: string | null = null,
): Promise<string | null> {
  const ids = assetIds.filter((id) => id !== exceptAssetId)
  if (ids.length === 0) return null
  const rows: { asset_id: string }[] = unwrap(
    await db()
      .from('post_slides')
      .select('asset_id')
      .eq('user_id', userId)
      .eq('post_id', postId)
      .eq('role', role)
      .eq('status', 'ready')
      .in('asset_id', ids),
  )
  const found = new Set(rows.map((row) => row.asset_id))
  return ids.find((id) => found.has(id)) ?? null
}

/** The finished image of the post's slide at `position` (0 is the cover), when it is still among the post's photos. */
export async function findSlideAssetAt(userId: string, postId: string, position: number, assetIds: string[]): Promise<string | null> {
  if (assetIds.length === 0) return null
  const rows: { asset_id: string }[] = unwrap(
    await db()
      .from('post_slides')
      .select('asset_id')
      .eq('user_id', userId)
      .eq('post_id', postId)
      .eq('position', position)
      .eq('status', 'ready')
      .in('asset_id', assetIds),
  )
  return rows[0]?.asset_id ?? null
}

/** A slide the worker took: whose it is, its post's Instagram account, and how many times the worker has taken it. */
export interface ClaimedSlide {
  lease: string
  userId: string
  /** The account the post belongs to, so the image lands in that account's Aset; null for an old post without one. */
  accountId: string | null
  attemptCount: number
  slide: SlideRecord
}

/** The worker's next slide due (see claim_next_slide), or null when none is. */
export async function claimNextSlide(): Promise<ClaimedSlide | null> {
  const { data, error } = await db().rpc('claim_next_slide')
  check(error)
  const row = ((data ?? []) as (SlideRow & { user_id: string; attempt_count: number })[])[0]
  if (!row) return null
  if (!row.lease) throw new Error('Slide lease missing. Apply the cancellation migration and restart the worker.')
  const post: { account_id: string | null } | null = unwrap(
    await db().from('posts').select('account_id').eq('id', row.post_id).maybeSingle(),
  )
  return {
    lease: row.lease,
    userId: row.user_id,
    accountId: post?.account_id ?? null,
    attemptCount: row.attempt_count,
    slide: toSlide(row),
  }
}

/** Back in the queue after `delayMs`, for a failure that may pass. Only a slide still being made. */
export async function requeueSlide(slideId: string, message: string, delayMs: number, lease: string, attemptCount?: number): Promise<void> {
  unwrap(await db().from('post_slides').update({ status: 'pending', lease: null, error: message,
    next_attempt_at: new Date(Date.now() + delayMs).toISOString(), updated_at: new Date().toISOString(),
    // Given: the try that just ended doesn't count.
    ...(attemptCount === undefined ? {} : { attempt_count: Math.max(attemptCount - 1, 0) }) })
    .eq('id', slideId).eq('lease', lease).eq('status', 'generating'))
}

/** The attempt holding the slide is still at work: claim_next_slide retakes a slide only after 5 silent minutes. */
export async function claimSlideAgain(slideId: string, lease: string): Promise<void> {
  unwrap(await db().from('post_slides').update({ claimed_at: new Date().toISOString() })
    .eq('id', slideId).eq('lease', lease).eq('status', 'generating'))
}

/** The owner's Coba lagi: a failed slide waits for the worker again. False when it isn't failed (anymore). */
export async function retrySlide(userId: string, slideId: string): Promise<boolean> {
  const { data, error } = await db().rpc('retry_slide', { p_user_id: userId, p_id: slideId })
  check(error)
  return data === true
}

/** The image is in the post. */
export async function attachSlide(slideId: string, assetId: string, lease: string): Promise<void> {
  const { error } = await db().rpc('attach_claimed_slide', { p_slide_id: slideId, p_asset_id: assetId, p_lease: lease })
  check(error)
}

/** What the slide says of its photos, once it is drawn. Only a slide still being made. */
export async function keepScene(slideId: string, scene: string, lease: string): Promise<void> {
  const { error } = await db().from('post_slides').update({ scene }).eq('id', slideId).eq('lease', lease)
  check(error)
}

/** Failed with the reason, for the owner to try again. Only a slide still being made. */
export async function failSlide(slideId: string, message: string, lease: string): Promise<void> {
  unwrap(
    await db()
      .from('post_slides')
      .update({ status: 'failed', lease: null, error: message, updated_at: new Date().toISOString() })
      .eq('id', slideId)
      .eq('lease', lease)
      .eq('status', 'generating'),
  )
}

/** Drops a waiting or failed slide. False when it is being made right now, or is already in the post. */
export async function deleteUnfinishedSlide(userId: string, slideId: string): Promise<boolean> {
  const rows: unknown[] = unwrap(
    await db()
      .from('post_slides')
      .delete()
      .eq('id', slideId)
      .eq('user_id', userId)
      .in('status', ['pending', 'failed', 'cancelled'])
      .select('id'),
  )
  return rows.length === 1
}

export interface Replacement {
  postId: string
  oldAssetId: string
  newAssetId: string
  headline: string
  scene: string
  format: ImageFormat
  role: SlideRole | null
  referenceImageId: string | null
  productGroupId: string | null
  includeLogo: boolean
  example: string | null
}

/** An edited slide's new image takes the old one's place, and keeps its prompt for the next edit. */
export async function replaceSlide(userId: string, replacement: Replacement): Promise<void> {
  const { error } = await db().rpc('replace_slide', {
    p_user_id: userId,
    p_post_id: replacement.postId,
    p_old_asset_id: replacement.oldAssetId,
    p_new_asset_id: replacement.newAssetId,
    p_headline: replacement.headline,
    p_scene: replacement.scene,
    p_format: replacement.format,
    p_role: replacement.role,
    p_reference_image_id: replacement.referenceImageId,
    p_product_group_id: replacement.productGroupId,
    p_include_logo: replacement.includeLogo,
    p_example: replacement.example,
  })
  check(error)
}
