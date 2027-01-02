import 'server-only'
import { randomUUID } from 'node:crypto'
import { SlideImageError, toPhotoJpeg, toReferenceDataUrl } from './slide-image'
import { assertStorageAvailable } from './storage-quota'
import { db } from './supabase'

/**
 * The image the owner attaches to a request in the Buat composer. It lives in the brand bucket, beside the other
 * reference material, because it is often another account's design.
 */
const BUCKET = 'brand'
const JPEG_PREFIX = 'data:image/jpeg;base64,'
/** The composer sends a JPEG of at most 1600 px; anything near this size is not what it sends. */
export const ATTACHMENT_MAX_LENGTH = 4_000_000
const DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/
/** Wide enough for the small print of a menu, a price list or a screenshot. */
const READING_WIDTH = 1080
const PATH = /^([0-9a-f-]{36})\/lampiran\/[0-9a-f-]{36}\.jpg$/

export interface Attachment {
  /** A JPEG: 640 px where it is drawn from, sharper where its words are read. */
  dataUrl: string
  bytes: Uint8Array
}

const bucket = () => db().storage.from(BUCKET)
const NOT_AN_IMAGE = { error: 'Lampiran harus berupa gambar.' }

async function encode(bytes: Uint8Array, width?: number): Promise<Attachment> {
  const dataUrl = await toReferenceDataUrl(bytes, width)
  return { dataUrl, bytes: Buffer.from(dataUrl.slice(JPEG_PREFIX.length), 'base64') }
}

/** What the composer sent, re-encoded small, which also proves it is an image. Null when nothing was attached. */
export async function readAttachment(value: unknown): Promise<Attachment | { error: string } | null> {
  return decode(value, (bytes) => encode(bytes))
}

/** The same for a model that has to read what the picture says. */
export async function readPicture(value: unknown): Promise<Attachment | { error: string } | null> {
  return decode(value, readableJpeg)
}

/** Test accounts on the test site for whom no model reads a picture (PICTURE_BLIND_USERS, empty everywhere else), to see what the app says then. */
export const readsNoPictures = (userId: string): boolean => (process.env.PICTURE_BLIND_USERS ?? '').split(',').includes(userId)

export const readableJpeg = (bytes: Uint8Array): Promise<Attachment> => encode(bytes, READING_WIDTH)

/** The same image kept sharp, for a template that shows it as its cover photo. */
export async function readPhotoAttachment(value: unknown): Promise<Pick<Attachment, 'bytes'> | { error: string } | null> {
  return decode(value, toPhotoJpeg)
}

async function decode<T>(value: unknown, encode: (bytes: Uint8Array) => Promise<T>): Promise<T | { error: string } | null> {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') return NOT_AN_IMAGE
  if (value.length > ATTACHMENT_MAX_LENGTH) return { error: 'Gambar lampiran terlalu besar.' }
  const base64 = DATA_URL.exec(value)?.[1]
  if (!base64) return NOT_AN_IMAGE
  try {
    return await encode(Buffer.from(base64, 'base64'))
  } catch (error) {
    if (error instanceof SlideImageError) return { error: 'Gambar lampiran tidak bisa dibaca.' }
    throw error
  }
}

/** Kept for the slides of a new post, which are made later, one request each. */
export async function saveAttachment(userId: string, attachment: Pick<Attachment, 'bytes'>): Promise<string> {
  const path = `${userId}/lampiran/${randomUUID()}.jpg`
  await assertStorageAvailable(userId, attachment.bytes.length)
  const { error } = await bucket().upload(path, attachment.bytes, { contentType: 'image/jpeg' })
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
  return path
}

/** A stored attachment as a data URL, drawn smaller with `small`. Null for any path that isn't one of the user's own attachments. */
export async function loadAttachment(userId: string, path: string, { small = false } = {}): Promise<string | null> {
  if (PATH.exec(path)?.[1] !== userId) return null
  const { data, error } = await bucket().download(path)
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
  const bytes = Buffer.from(await data.arrayBuffer())
  return small ? toReferenceDataUrl(bytes) : `${JPEG_PREFIX}${bytes.toString('base64')}`
}

/** A second file of the same picture, so that what was made from it outlives the chat it came from. Null when it is gone. */
export async function copyAttachment(userId: string, path: string): Promise<string | null> {
  const dataUrl = await loadAttachment(userId, path)
  return dataUrl && saveAttachment(userId, { bytes: Buffer.from(dataUrl.slice(JPEG_PREFIX.length), 'base64') })
}

export async function removeAttachment(path: string): Promise<void> {
  const { error } = await bucket().remove([path])
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
}

/** Removes a picture once nothing needs it any more: an idea, its job and its slides share one file. */
export async function removeUnusedAttachment(userId: string, path: string): Promise<void> {
  const counts = await Promise.all([
    db().from('content_ideas').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('attachment->>path', path),
    db().from('post_slides').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('attachment_path', path),
    db().from('content_jobs').select('post_id', { count: 'exact', head: true }).eq('user_id', userId).eq('payload->>attachmentPath', path),
  ])
  for (const { error } of counts) if (error) throw error
  if (counts.every(({ count }) => count === 0)) await removeAttachment(path)
}
