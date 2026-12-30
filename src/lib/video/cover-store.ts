import 'server-only'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import type { AccountScope } from '../auth'
import { describeError } from '../errors'
import { isUuid } from '../params'
import { db, unwrap } from '../supabase'
import { cleanCoverWords, COVER_SIZE, isCoverSlug } from './cover-design'
import { VideoError } from './error'
import type { CoverChoice, CoverPicture, VideoCover } from './options'
import type { StoredCover } from './projects'
import { removeVideoFiles, signVideoPaths, storeVideoPicture } from './storage'

/** The covers of videos: one JPEG per project, and what it was made from beside it. */

/** Far more than a cover of 1080×1920 takes. */
export const COVER_MAX_BYTES = 6 * 1024 * 1024
/** The longest film there is a moment of. */
const AT_MAX_MS = 10 * 60_000

function readPicture(value: unknown): CoverPicture | null {
  if (value === null || value === undefined) return null
  const { assetId, atMs, focus } = value as { assetId?: unknown; atMs?: unknown; focus?: { x?: unknown; y?: unknown } }
  const within = (number: unknown, max: number): number => {
    if (typeof number !== 'number' || !(number >= 0 && number <= max)) throw new VideoError('invalid_media')
    return number
  }
  if (typeof assetId !== 'string' || !isUuid(assetId)) throw new VideoError('invalid_media')
  return { assetId, atMs: Math.round(within(atMs, AT_MAX_MS)), focus: { x: within(focus?.x, 1), y: within(focus?.y, 1) } }
}

/** What the browser says a cover was made from. It only opens the panel again, it never decides whose file is read. */
export function readCoverChoice(text: unknown): CoverChoice {
  let value: unknown
  try {
    value = JSON.parse(typeof text === 'string' && text.length <= 4000 ? text : '')
  } catch {
    throw new VideoError('invalid_media')
  }
  const { slug, words, picture, brand } = (value ?? {}) as Record<string, unknown>
  if (typeof slug !== 'string' || !isCoverSlug(slug)) throw new VideoError('invalid_media')
  return { slug, words: cleanCoverWords(words), picture: readPicture(picture), brand: brand === true }
}

/** The picture written anew, so what is stored is a JPEG of the right size and nothing else. */
async function checked(bytes: Uint8Array): Promise<Buffer> {
  const image = sharp(bytes, { limitInputPixels: COVER_SIZE.width * COVER_SIZE.height })
  const info = await image.metadata().catch(() => null)
  if (info?.format !== 'jpeg' || info.width !== COVER_SIZE.width || info.height !== COVER_SIZE.height) throw new VideoError('bad_file')
  return image.jpeg({ quality: 92 }).toBuffer().catch(() => { throw new VideoError('bad_file') })
}

export async function currentCover({ userId, accountId }: AccountScope, id: string): Promise<StoredCover | null> {
  const row = unwrap(await db().from('video_projects').select('cover').eq('id', id).eq('user_id', userId).eq('account_id', accountId).maybeSingle()) as { cover: StoredCover | null } | null
  if (!row) throw new VideoError('project_missing')
  return row.cover
}

/** Two tabs that save at once leave at most one file nobody names, which the sweep takes. */
async function replaceCover(scope: AccountScope, id: string, cover: StoredCover | null): Promise<void> {
  const before = await currentCover(scope, id)
  const rows = unwrap(await db().from('video_projects').update({ cover, updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', scope.userId).eq('account_id', scope.accountId).select('id')) as unknown[]
  if (!rows.length) throw new VideoError('project_missing')
  await removeVideoFiles([before?.path])
    .catch((error: unknown) => console.error('[video] sampul lama gagal dihapus, dibersihkan nanti:', describeError(error)))
}

export async function saveCover(scope: AccountScope, id: string, choice: CoverChoice, bytes: Uint8Array, by: VideoCover['by'] = 'owner'): Promise<VideoCover> {
  const jpeg = await checked(bytes)
  // Before anything is stored: a file for a project that isn't there would only wait for the sweep.
  await currentCover(scope, id)
  const path = `${scope.userId}/cover/${randomUUID()}.jpg`
  await storeVideoPicture(path, jpeg)
  await replaceCover(scope, id, { path, ...choice, by })
  const url = (await signVideoPaths([path])).get(path)
  if (!url) throw new Error('Supabase Storage: sampul tidak dapat dibuka')
  return { ...choice, by, url }
}

/** Back to the frame the owner picks at the export. */
export const removeCover = (scope: AccountScope, id: string) => replaceCover(scope, id, null)

/** The template of the last cover the owner made themself, so the covers of one profile keep one look. */
export async function lastCoverSlug({ userId, accountId }: AccountScope): Promise<string | null> {
  const row = unwrap(await db().from('video_projects').select('cover').eq('user_id', userId).eq('account_id', accountId).eq('cover->>by', 'owner')
    .order('updated_at', { ascending: false }).limit(1).maybeSingle()) as { cover: StoredCover } | null
  return row?.cover.slug ?? null
}
