import 'server-only'
import { createWriteStream, openAsBlob } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadable } from 'node:stream/web'
import { db } from '../supabase'

/** The private bucket of the video editor. Its signed links carry a token: never log them. */
const bucket = () => db().storage.from('video')
/** Where browsers send files: Storage itself refuses anything over 20 MB or of another type there, whatever was announced. */
const incoming = () => db().storage.from('unggah')
export const VIEW_TTL_SECONDS = 60 * 60
/** The music everyone shares: never deleted with the row of someone who used it. */
export const MUSIC_FOLDER = 'library/'

/** Links to view `paths` by path; one that can't be signed is missing. */
export async function signVideoPaths(paths: readonly (string | null | undefined)[], ttlSeconds = VIEW_TTL_SECONDS): Promise<Map<string, string>> {
  const wanted = [...new Set(paths.filter((path): path is string => Boolean(path)))]
  if (!wanted.length) return new Map()
  const { data, error } = await bucket().createSignedUrls(wanted, ttlSeconds)
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
  return new Map(data.flatMap((item) => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []))
}

/** Where the browser sends a file itself, past the site's own server and its body limit. */
export async function signVideoUpload(path: string): Promise<string> {
  const { data, error } = await incoming().createSignedUploadUrl(path)
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
  return data.signedUrl
}

/** How large an uploaded object is, and whether it still has to be accepted; null when it isn't there. */
export async function uploadedObject(path: string): Promise<{ bytes: number; accepted: boolean } | null> {
  for (const [place, accepted] of [[incoming(), false], [bucket(), true]] as const) {
    const { data, error } = await place.info(path)
    if (!error && data) return { bytes: data.size ?? 0, accepted }
  }
  return null
}

/** Moves a checked upload in with the editor's files, where the worker opens it. */
export async function acceptUpload(path: string): Promise<void> {
  const { error } = await incoming().move(path, path, { destinationBucket: 'video' })
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
}

export async function removeUploads(paths: readonly string[]): Promise<void> {
  if (!paths.length) return
  const { error } = await incoming().remove([...paths])
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
}

/** Stores a small picture that is already in memory. */
export async function storeVideoPicture(path: string, bytes: Buffer): Promise<void> {
  const { error } = await bucket().upload(path, bytes, { contentType: 'image/jpeg', cacheControl: '31536000' })
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
}

/** Stores a file from the disk, read as it is sent. */
export async function storeVideoFile(path: string, file: string, contentType: string): Promise<void> {
  const { error } = await bucket().upload(path, await openAsBlob(file, { type: contentType }), { contentType, upsert: true, cacheControl: '31536000' })
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
}

/** Streams a signed Storage link to a file; false when the object is gone. */
export async function saveSigned(url: string, file: string, signal: AbortSignal): Promise<boolean> {
  const response = await fetch(url, { signal })
  if (response.status === 404 || response.status === 400) { await response.body?.cancel(); return false }
  if (!response.ok || !response.body) throw new Error(`Supabase Storage: ${response.status}`)
  await pipeline(Readable.fromWeb(response.body as WebReadable), createWriteStream(file), { signal })
  return true
}

export async function removeVideoFiles(paths: readonly (string | null | undefined)[]): Promise<void> {
  const wanted = paths.filter((path): path is string => Boolean(path) && !path!.startsWith(MUSIC_FOLDER))
  if (!wanted.length) return
  const { error } = await bucket().remove(wanted)
  if (error) throw new Error(`Supabase Storage: ${error.message}`)
}
