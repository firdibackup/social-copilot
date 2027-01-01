import 'server-only'
import { spawn } from 'node:child_process'
import { matrixOf, toolEnv } from './engine/node/media'
import type { AssetKind } from './options'

/*
 * FFmpeg and other programs, run without a shell. Files come from strangers, so FFmpeg may only open local files, and
 * only as containers that hold media: a playlist renamed to .mp4 would otherwise read other files of the server.
 */
export const ffmpegPath = () => process.env.FFMPEG_PATH?.trim() || 'ffmpeg'
export const ffprobePath = () => process.env.FFPROBE_PATH?.trim() || 'ffprobe'

const CONTAINERS = 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,mp3,aac,wav,ogg,flac'
export const SAFE_INPUT = ['-protocol_whitelist', 'file', '-format_whitelist', CONTAINERS]
const THREADS = ['-threads', '2']

/** The file is not a video or sound FFmpeg can read. */
export class BadMediaFile extends Error {
  override name = 'BadMediaFile'
}

export interface RunOptions {
  signal?: AbortSignal
  timeoutMs?: number
  onStdout?: (chunk: Buffer) => void
  env?: NodeJS.ProcessEnv
}

/** Runs a program to its end; its output, or an error with the last lines it wrote. Aborting kills it at once. */
export function run(command: string, args: readonly string[], options: RunOptions = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted()
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env: options.env ?? toolEnv() })
    const out: Buffer[] = []
    let tail = ''
    let timedOut = false
    const kill = () => child.kill('SIGKILL')
    const timer = setTimeout(() => { timedOut = true; kill() }, options.timeoutMs ?? 10 * 60_000)
    options.signal?.addEventListener('abort', kill, { once: true })
    child.stdout.on('data', (chunk: Buffer) => { if (options.onStdout) options.onStdout(chunk); else out.push(chunk) })
    child.stderr.on('data', (chunk: Buffer) => { tail = (tail + chunk.toString()).slice(-2000) })
    const done = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', kill) }
    child.on('error', (error) => { done(); reject(error) })
    child.on('close', (code) => {
      done()
      if (options.signal?.aborted) reject(options.signal.reason)
      else if (timedOut) reject(new Error(`${command}: terlalu lama`))
      else if (code !== 0) reject(new Error(`${command}: kode ${code}: ${tail.trim().slice(-600)}`))
      else resolve(Buffer.concat(out))
    })
  })
}

/** Runs FFmpeg and says how far it is, 0..1, when the length of the result is known. */
export async function ffmpeg(args: readonly string[], options: RunOptions & { totalMs?: number; onProgress?: (fraction: number) => void } = {}): Promise<void> {
  const { totalMs, onProgress, ...rest } = options
  let pending = ''
  await run(ffmpegPath(), ['-hide_banner', '-nostdin', '-y', '-loglevel', 'error', '-progress', 'pipe:1', ...args], {
    ...rest,
    onStdout: (chunk) => {
      const lines = (pending + chunk.toString()).split('\n')
      pending = lines.pop() ?? ''
      const at = lines.findLast((line) => line.startsWith('out_time_us='))
      const ms = Number(at?.slice(12)) / 1000
      if (onProgress && totalMs && ms > 0) onProgress(Math.min(1, ms / totalMs))
    },
  })
}

export interface Probe {
  kind: 'video' | 'audio'
  durationMs: number
  /** As shown: a phone's rotation is applied. 0 for sound. */
  width: number
  height: number
  hasAudio: boolean
  hdr: boolean
  /** How its colours are packed; an unlabelled small film is taken for the older BT.601. */
  matrix: 'bt709' | 'bt601'
}

interface ProbeStream {
  codec_type?: string; codec_name?: string; width?: number; height?: number; color_transfer?: string; color_space?: string
  disposition?: { attached_pic?: number }; side_data_list?: { rotation?: number }[]
}

/** What FFmpeg finds in the file itself; the name and the browser's word for it count for nothing. */
export async function probe(path: string, signal?: AbortSignal): Promise<Probe> {
  const answer = await run(ffprobePath(), ['-v', 'error', ...SAFE_INPUT, '-show_entries',
    'format=duration:stream=codec_type,codec_name,width,height,color_transfer,color_space:stream_disposition=attached_pic:stream_side_data=rotation', '-of', 'json', path],
  { signal, timeoutMs: 60_000 }).catch((error: unknown) => {
    if (signal?.aborted || (error as NodeJS.ErrnoException).code) throw error
    throw new BadMediaFile('ffprobe')
  })
  const { streams = [], format = {} } = JSON.parse(answer.toString()) as { streams?: ProbeStream[]; format?: { duration?: string } }
  // A song's cover art is a video stream too.
  const picture = streams.find((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
  const sound = streams.some((stream) => stream.codec_type === 'audio')
  // A recording made in the browser carries no length; the converted file does.
  const durationMs = Math.round((Number(format.duration) || 0) * 1000)
  if (!picture && !sound) throw new BadMediaFile('tanpa gambar dan suara')
  if (picture && !(picture.width && picture.height)) throw new BadMediaFile('ukuran gambar')
  const turned = Math.abs((picture?.side_data_list?.find((item) => item.rotation !== undefined)?.rotation ?? 0) % 180) === 90
  return {
    kind: picture ? 'video' : 'audio', durationMs,
    width: (turned ? picture?.height : picture?.width) ?? 0,
    height: (turned ? picture?.width : picture?.height) ?? 0,
    hasAudio: sound,
    hdr: /smpte2084|arib-std-b67/.test(picture?.color_transfer ?? ''),
    matrix: matrixOf({ colorSpace: picture?.color_space ?? null, height: picture?.height ?? 0 }),
  }
}

const from = (startMs: number) => startMs ? ['-ss', String(startMs / 1000)] : []
const fitInside = (long: number, short: number) =>
  `scale=w='if(gt(iw,ih),min(${long},iw),min(${short},iw))':h='if(gt(iw,ih),min(${short},ih),min(${long},ih))':force_original_aspect_ratio=decrease:force_divisible_by=2`
/** Every copy leaves as BT.709 and says so in full, else a browser and FFmpeg show the same film in different colours. */
const BT709 = 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv'
const SDR = 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv'

/**
 * The file the render reads (1080p at most, 30 fps, H.264 with a keyframe each second, so seeking is quick), the light
 * one for the preview, and a still. One pass over the source makes both videos. `info` is about the part from `startMs`.
 */
export async function convertVideo(
  source: string, info: Probe, out: { file: string; proxy: string; poster: string }, maxMs: number,
  { startMs = 0, ...options }: { signal?: AbortSignal; startMs?: number; onProgress?: (fraction: number) => void } = {},
): Promise<void> {
  const seconds = Math.max(1, Math.min(info.durationMs || maxMs, maxMs) / 1000)
  // Never above what the bucket takes, however long and busy the picture is.
  const kbps = Math.min(8000, Math.floor((150 * 8 * 1024) / seconds))
  const sound = info.hasAudio ? ['-c:a', 'aac', '-ar', '48000', '-ac', '2'] : ['-an']
  const audio = (rate: string) => info.hasAudio ? ['-map', '0:a:0', ...sound, '-b:a', rate] : sound
  const limit = ['-t', String(maxMs / 1000)]
  await ffmpeg([
    ...SAFE_INPUT, ...from(startMs), ...THREADS, '-i', source,
    '-filter_complex', `[0:v:0]fps=30,${fitInside(1920, 1080)},${info.hdr ? `${SDR},` : ''}setsar=1,scale=out_range=tv,format=yuv420p,${!info.hdr && info.matrix === 'bt601' ? 'colormatrix=bt601:bt709,' : ''}${BT709},split[a][b];[b]${fitInside(854, 480)}[p]`,
    '-map', '[a]', ...audio('160k'), ...limit, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-maxrate', `${kbps}k`, '-bufsize', `${kbps * 2}k`,
    '-g', '30', ...THREADS, '-map_metadata', '-1', '-movflags', '+faststart', out.file,
    '-map', '[p]', ...audio('96k'), ...limit, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28',
    '-g', '15', ...THREADS, '-map_metadata', '-1', '-movflags', '+faststart', out.proxy,
  ], { ...options, totalMs: seconds * 1000, timeoutMs: 20 * 60_000 })
  await poster(out.file, out.poster, Math.min(1000, (seconds * 1000) / 3), options.signal)
}

/** One moment of a video as a small JPEG. */
export async function poster(video: string, out: string, atMs: number, signal?: AbortSignal): Promise<void> {
  await ffmpeg(['-ss', String(atMs / 1000), ...SAFE_INPUT, '-i', video, '-frames:v', '1', '-vf', fitInside(640, 640), '-q:v', '4', '-update', '1', out], { signal, timeoutMs: 60_000 })
}

/** `maxMs` of a film as it is, without its sound and what else the file carries; from the first key frame at or before `startMs`. */
export const silentCopy = (source: string, out: string, maxMs: number, maxBytes: number, signal?: AbortSignal, startMs = 0): Promise<void> =>
  ffmpeg([...SAFE_INPUT, ...from(startMs), '-i', source, '-t', String(maxMs / 1000), '-map', '0:v:0', '-an', '-map_metadata', '-1', '-c', 'copy', '-fs', String(maxBytes), '-f', 'mp4', out], { signal, timeoutMs: 60_000 })

export async function convertAudio(source: string, out: string, maxMs: number,
  { startMs = 0, ...options }: { signal?: AbortSignal; startMs?: number; totalMs?: number; onProgress?: (fraction: number) => void } = {}): Promise<void> {
  await ffmpeg([...SAFE_INPUT, ...from(startMs), '-i', source, '-map', '0:a:0', '-vn', '-t', String(maxMs / 1000), '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2',
    '-map_metadata', '-1', '-movflags', '+faststart', out], options)
}

/** Parts of a file's sound, one after the other, as WAV. */
export function joinSound(source: string, out: string, parts: readonly { startMs: number; endMs: number }[], signal?: AbortSignal): Promise<void> {
  const cuts = parts.map(({ startMs, endMs }, at) => `[0:a:0]atrim=start=${startMs / 1000}:end=${endMs / 1000},asetpts=PTS-STARTPTS[p${at}]`)
  const filter = `${cuts.join(';')};${parts.map((_, at) => `[p${at}]`).join('')}concat=n=${parts.length}:v=0:a=1[out]`
  return ffmpeg([...SAFE_INPUT, '-i', source, '-filter_complex', filter, '-map', '[out]', '-c:a', 'pcm_s16le', out], { signal })
}

/** A part of a file's sound, small, for speech recognition. */
export const cutSound = (source: string, out: string, startMs: number, durationMs: number, signal?: AbortSignal): Promise<unknown> =>
  ffmpeg([...SAFE_INPUT, '-ss', String(startMs / 1000), '-i', source, '-t', String(durationMs / 1000), '-map', '0:a:0', '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', out], { signal })

const WAVE_RATE = 8000
/** Twenty points a second, at most 2000: enough to draw the bars and to snap a cut to a pause. */
export const wavePoints = (durationMs: number) => Math.max(1, Math.min(2000, Math.ceil(durationMs / 50)))

/** Loudness from sound samples, 0..100, evenly spread over the whole length; the loudest part is 100. */
export async function waveform(path: string, durationMs: number, signal?: AbortSignal): Promise<number[]> {
  const points = wavePoints(durationMs)
  const peaks = new Array<number>(points).fill(0)
  const samplesPerPoint = Math.max(1, (durationMs / 1000) * WAVE_RATE / points)
  let index = 0
  let odd: Buffer | null = null
  await run(ffmpegPath(), ['-hide_banner', '-nostdin', '-loglevel', 'error', ...SAFE_INPUT, '-i', path, '-map', '0:a:0', '-ac', '1', '-ar', String(WAVE_RATE), '-f', 's16le', 'pipe:1'], {
    signal,
    onStdout: (chunk) => {
      const bytes = odd ? Buffer.concat([odd, chunk]) : chunk
      const even = bytes.length - (bytes.length % 2)
      odd = even < bytes.length ? Buffer.from(bytes.subarray(even)) : null
      for (let at = 0; at < even; at += 2) {
        const point = Math.min(points - 1, Math.floor(index++ / samplesPerPoint))
        peaks[point] = Math.max(peaks[point], Math.abs(bytes.readInt16LE(at)))
      }
    },
  })
  const loudest = Math.max(1, ...peaks)
  return peaks.map((peak) => Math.round((peak / loudest) * 100))
}

/** How loud a recording is, one value per `stepMs`. */
export async function soundLevels(path: string, stepMs: number, signal?: AbortSignal): Promise<Float32Array> {
  const pcm = await run(ffmpegPath(), ['-hide_banner', '-nostdin', '-loglevel', 'error', ...SAFE_INPUT, '-i', path, '-map', '0:a:0', '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1'], { signal })
  const size = stepMs * 16
  const levels = new Float32Array(Math.floor(pcm.length / 2 / size))
  for (let at = 0; at < levels.length; at++) {
    let sum = 0
    for (let n = 0; n < size; n++) sum += (pcm.readInt16LE((at * size + n) * 2) / 32768) ** 2
    levels[at] = Math.sqrt(sum / size)
  }
  return levels
}

export const extensionOf: Record<AssetKind, { file: string; type: string }> = {
  video: { file: 'mp4', type: 'video/mp4' },
  audio: { file: 'm4a', type: 'audio/mp4' },
  image: { file: 'jpg', type: 'image/jpeg' },
}
