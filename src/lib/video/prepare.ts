import 'server-only'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { hasStorageRoom } from '../storage-quota'
import { VideoError } from './error'
import { convertAudio, convertVideo, extensionOf, probe, waveform, type Probe } from './ffmpeg'
import { heavy } from './heavy'
import { UPLOAD_LIMITS, type AssetKind } from './options'
import { removeVideoFiles, storeVideoFile } from './storage'

/** What a file turned out to be and where its usable copies are, as columns of video_assets. */
export interface PreparedFile {
  kind: AssetKind
  storage_path: string
  proxy_path: string | null
  poster_path: string | null
  duration_ms: number
  width: number | null
  height: number | null
  size_bytes: number
  has_audio: boolean
  waveform: number[] | null
}

export interface PrepareOptions {
  /** What it was taken for. A video sent as sound keeps only its sound. */
  wanted: AssetKind
  /** Where the part to keep begins; a picture has none. */
  startMs?: number
  /** Cut a long file here; without it a file over the upload limit is refused. */
  cutMs?: number
  /** Refuse a file longer than this, whatever part of it was asked for. */
  longestMs?: number
  signal: AbortSignal
  onProgress?: (fraction: number) => void
}

const IMAGE_SIDE = 1920
const POSTER_SIDE = 640
const JPEG = { quality: 88, mozjpeg: true }

/** The picture's own format, or null when it isn't a picture. SVG, GIF, HEIC and the like are refused. */
async function pictureFormat(path: string): Promise<string | null> {
  const found = await sharp(path, { limitInputPixels: 120_000_000 }).metadata().catch(() => null)
  if (!found?.format) return null
  const known = ['jpeg', 'png', 'webp', 'avif'].includes(found.format) || (found.format === 'heif' && found.compression === 'av1')
  if (!known || !found.width || !found.height) throw new VideoError('bad_file', found.format)
  return found.format
}

async function preparePicture(source: string, dir: string): Promise<{ values: Pick<PreparedFile, 'width' | 'height'>; file: string; poster: string; ending: 'png' | 'jpg' }> {
  const picture = () => sharp(source, { limitInputPixels: 120_000_000 }).rotate()
  // A cut-out (a logo, a sticker) keeps its see-through parts.
  const clear = !(await sharp(source, { limitInputPixels: 120_000_000 }).resize(200, 200, { fit: 'inside' }).stats()).isOpaque
  const ending = clear ? 'png' : 'jpg'
  const file = join(dir, `picture.${ending}`)
  const poster = join(dir, 'picture-poster.jpg')
  const sized = picture().resize(IMAGE_SIDE, IMAGE_SIDE, { fit: 'inside', withoutEnlargement: true }).toColourspace('srgb')
  const { width, height } = await (clear ? sized.png({ compressionLevel: 9 }) : sized.jpeg(JPEG)).toFile(file)
  await sharp(file).resize(POSTER_SIDE, POSTER_SIDE, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 78 }).toFile(poster)
  return { values: { width, height }, file, poster, ending }
}

const bytesOf = async (paths: readonly string[]) => (await Promise.all(paths.map((path) => stat(path)))).reduce((sum, { size }) => sum + size, 0)

/**
 * Makes a file from outside safe and usable: checked by what is in it, converted to what the engine reads, stored with
 * a light copy for the preview, a still and its loudness. `id` names the files under the owner's folder.
 */
export async function prepareFile(userId: string, id: string, source: string, dir: string, options: PrepareOptions): Promise<PreparedFile> {
  const { signal, onProgress } = options
  const at = (name: string) => `${userId}/media/${id}${name}`
  const save = async (files: readonly { path: string; file: string; type: string }[]) => {
    const bytes = await bytesOf(files.map((item) => item.file))
    if (!(await hasStorageRoom(userId, bytes, 'video'))) throw new VideoError('storage')
    try {
      for (const item of files) { signal.throwIfAborted(); await storeVideoFile(item.path, item.file, item.type) }
    } catch (error) {
      await removeVideoFiles(files.map((item) => item.path)).catch(() => undefined)
      throw error
    }
    return bytes
  }

  if (await pictureFormat(source)) {
    const { values, file, poster, ending } = await preparePicture(source, dir)
    const paths = { storage_path: at(`.${ending}`), poster_path: at('-poster.jpg') }
    const size_bytes = await save([
      { path: paths.storage_path, file, type: ending === 'png' ? 'image/png' : 'image/jpeg' },
      { path: paths.poster_path, file: poster, type: 'image/jpeg' },
    ])
    return { kind: 'image', ...values, ...paths, proxy_path: null, duration_ms: 0, size_bytes, has_audio: false, waveform: null }
  }

  const whole = await probe(source, signal)
  const startMs = options.startMs ?? 0
  if (options.longestMs && whole.durationMs > options.longestMs) throw new VideoError('link_long')
  // Its length can be unknown (0); there is then nothing to compare with.
  if (whole.durationMs && startMs > whole.durationMs - 500) throw new VideoError('start_late')
  const found = { ...whole, durationMs: Math.max(0, whole.durationMs - startMs) }
  const info: Probe = options.wanted === 'audio' && found.hasAudio ? { ...found, kind: 'audio' } : found
  const kind = info.kind
  const limit = UPLOAD_LIMITS[kind].ms
  if (options.cutMs === undefined && info.durationMs > limit) throw new VideoError('too_long')
  const maxMs = Math.min(options.cutMs ?? limit, limit)
  const file = join(dir, `ready.${extensionOf[kind].file}`)
  if (kind === 'audio') {
    await convertAudio(source, file, maxMs, { signal, startMs, totalMs: Math.min(info.durationMs || maxMs, maxMs), onProgress })
    const { durationMs } = await probe(file, signal)
    const storage_path = at('.m4a')
    const wave = await waveform(file, durationMs, signal)
    const size_bytes = await save([{ path: storage_path, file, type: extensionOf.audio.type }])
    return { kind, storage_path, proxy_path: null, poster_path: null, duration_ms: durationMs, width: null, height: null, size_bytes, has_audio: true, waveform: wave }
  }
  const proxy = join(dir, 'ready-proxy.mp4')
  const poster = join(dir, 'ready-poster.jpg')
  await heavy(signal, () => convertVideo(source, info, { file, proxy, poster }, maxMs, { signal, startMs, onProgress }))
  // Measured again: a browser recording has no length until now, and the picture may have been scaled.
  const made = await probe(file, signal)
  const wave = made.hasAudio ? await waveform(file, made.durationMs, signal) : null
  const paths = { storage_path: at('.mp4'), proxy_path: at('-proxy.mp4'), poster_path: at('-poster.jpg') }
  const size_bytes = await save([
    { path: paths.storage_path, file, type: 'video/mp4' }, { path: paths.proxy_path, file: proxy, type: 'video/mp4' },
    { path: paths.poster_path, file: poster, type: 'image/jpeg' },
  ])
  return { kind, ...paths, duration_ms: made.durationMs, width: made.width, height: made.height, size_bytes, has_audio: made.hasAudio, waveform: wave }
}
