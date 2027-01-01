/** Helpers for uploads and the editor's timeline: normalise, proxy, poster, thumbnails, waveform, scenes, focus. */
import sharp from 'sharp'
import { ffmpeg, input, matrixOf, MediaError, output, probe, type RunOptions } from './media'

export { probe }

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2)

/** Fits a picture within `long` × `short`, never larger than it is. */
export function fitSize(width: number, height: number, long: number, short: number): { width: number; height: number } {
  const scale = Math.min(1, long / Math.max(width, height), short / Math.min(width, height))
  return { width: even(width * scale), height: even(height * scale) }
}

const HDR = new Set(['smpte2084', 'arib-std-b67'])
const TONEMAP = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv'
/** All three tags: with only some of them, a browser guesses by picture size and reds shift. */
const TAG_BT709 = 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv'

async function h264(source: string, out: string, size: { long: number; short: number }, extra: string[], options: RunOptions) {
  const info = await probe(source, options)
  if (!info.videoCodec) throw new MediaError('bad_media', 'no picture in the video')
  const { width, height } = fitSize(info.width, info.height, size.long, size.short)
  const matrix = info.colorSpace?.startsWith('bt2020') ? 'bt2020' : matrixOf(info)
  const encode = (tonemap: boolean) =>
    ffmpeg([
      ...input(source), '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1',
      '-vf', [
        tonemap ? TONEMAP : '', `scale=${width}:${height}:out_range=tv`, 'fps=30', 'format=yuv420p',
        tonemap || matrix === 'bt709' ? '' : `colormatrix=${matrix}:bt709`, TAG_BT709,
      ].filter(Boolean).join(','),
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-c:v', 'libx264', '-preset', 'veryfast', '-threads', '2', ...extra,
      '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-f', 'mp4', output(out),
    ], { timeoutMs: 900_000, ...options })
  const hdr = HDR.has(info.colorTransfer ?? '')
  try {
    await encode(hdr)
  } catch (error) {
    // An FFmpeg without zscale can't tone-map; the colours come out flat but the upload works.
    if (!hdr || !(error instanceof MediaError) || error.code !== 'ffmpeg_failed') throw error
    await encode(false)
  }
  return { ...(await probe(out, options)), hadHdr: hdr }
}

/** An upload made ready for editing: at most 1080p 30 fps H.264 + AAC, phone metadata (place, device) removed. */
export const normalizeVideo = (source: string, out: string, options: RunOptions = {}) =>
  h264(source, out, { long: 1920, short: 1080 }, ['-crf', '20'], options)

/** The small copy the browser preview plays: 540p with a key frame every half second for quick seeking. */
export const makeProxy = (source: string, out: string, options: RunOptions = {}) =>
  h264(source, out, { long: 960, short: 540 }, ['-crf', '27', '-g', '15'], options)

export async function normalizeImage(source: string | Buffer, out: string): Promise<{ width: number; height: number }> {
  const info = await sharp(source, { limitInputPixels: 80_000_000 })
    .rotate()
    .resize({ width: 2160, height: 2160, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90 })
    .toFile(out)
    .catch(() => { throw new MediaError('bad_media', 'not a readable picture') })
  return { width: info.width, height: info.height }
}

export async function normalizeAudio(source: string, out: string, options: RunOptions = {}) {
  await ffmpeg([...input(source), '-vn', '-map', '0:a:0', '-map_metadata', '-1', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', '-f', 'ipod', output(out)], options)
  return probe(out, options)
}

export async function makePoster(source: string, out: string, atMs = 0, options: RunOptions = {}) {
  await ffmpeg(['-ss', (atMs / 1000).toFixed(3), ...input(source), '-frames:v', '1', '-q:v', '3', output(out)], options)
}

/** A strip of `count` frames side by side, spread over the video, for the timeline. */
export async function makeThumbnails(source: string, out: string, count: number, height = 120, options: RunOptions = {}) {
  const info = await probe(source, options)
  if (!info.videoCodec || !info.durationMs) throw new MediaError('bad_media', 'no picture in the video')
  const width = even((info.width / info.height) * height)
  await ffmpeg([
    ...input(source), '-an', '-vf', `fps=${(count * 1000) / info.durationMs}:round=up,scale=${width}:${height},tile=${count}x1`,
    '-frames:v', '1', '-q:v', '4', output(out),
  ], options)
  return { count, width, height }
}

/** Peak level 0..1 for each slice of the sound, `perSecond` slices a second. */
export async function waveform(source: string, perSecond = 40, options: RunOptions = {}): Promise<number[]> {
  const rate = 8000
  const { stdout } = await ffmpeg(['-v', 'error', ...input(source), '-vn', '-map', '0:a:0', '-ac', '1', '-ar', String(rate), '-f', 's16le', 'pipe:1'], options)
  const samples = Math.floor(stdout.length / 2)
  const size = Math.max(1, Math.round(rate / perSecond))
  const peaks: number[] = []
  for (let start = 0; start < samples; start += size) {
    let peak = 0
    for (let i = start; i < Math.min(start + size, samples); i++) peak = Math.max(peak, Math.abs(stdout.readInt16LE(i * 2)))
    peaks.push(Math.round((peak / 32768) * 1000) / 1000)
  }
  return peaks
}

/** Where the picture cuts to something else, in milliseconds. */
export async function detectScenes(source: string, threshold = 0.3, options: RunOptions = {}): Promise<number[]> {
  const { stderr } = await ffmpeg([...input(source), '-an', '-vf', `scale=320:-2,select='gt(scene,${threshold})',showinfo`, '-f', 'null', '-'], options)
  return [...stderr.matchAll(/pts_time:([\d.]+)/g)].map((match) => Math.round(Number(match[1]) * 1000))
}

/**
 * Where the eye goes in a picture (skin tones, saturation, detail), as fractions, for `Clip.focus`. Cheap, and a
 * starting guess rather than face detection.
 */
export async function focusPoint(source: string | Buffer): Promise<{ x: number; y: number }> {
  const { data } = await sharp(source).rotate().resize({ width: 320, height: 320, fit: 'inside' }).toBuffer({ resolveWithObject: true })
  const meta = await sharp(data).metadata()
  const side = Math.round(Math.min(meta.width!, meta.height!) / 2)
  const { info } = await sharp(data)
    .resize({ width: side, height: side, fit: 'cover', position: sharp.strategy.attention })
    .toBuffer({ resolveWithObject: true })
  const scale = side / Math.min(meta.width!, meta.height!)
  const found = info as typeof info & { attentionX?: number; attentionY?: number }
  if (found.attentionX === undefined || found.attentionY === undefined) return { x: 0.5, y: 0.5 }
  const clamp = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000
  return { x: clamp(found.attentionX / (meta.width! * scale)), y: clamp(found.attentionY / (meta.height! * scale)) }
}
