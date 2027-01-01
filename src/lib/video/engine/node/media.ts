/**
 * Running FFmpeg and ffprobe, which stay separate programs. Input files are read as local files only, so a crafted
 * file cannot make FFmpeg fetch from the network.
 */
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

export type MediaErrorCode = 'aborted' | 'timeout' | 'ffmpeg_missing' | 'ffmpeg_failed' | 'bad_media'

export class MediaError extends Error {
  constructor(readonly code: MediaErrorCode, detail = '') {
    super(detail ? `${code}: ${detail}` : code)
    this.name = 'MediaError'
  }
}

export const ffmpegPath = () => process.env.FFMPEG_PATH || 'ffmpeg'
export const ffprobePath = () => process.env.FFPROBE_PATH || 'ffprobe'

/** What FFmpeg and Python may see of our environment: they read files made by strangers, so never the app's keys. */
const FOR_TOOLS = ['PATH', 'HOME', 'LANG', 'TMPDIR', 'MALLOC_ARENA_MAX', 'MALLOC_MMAP_THRESHOLD_', 'HF_HOME', 'XDG_CACHE_HOME', 'OMP_NUM_THREADS']
export const toolEnv = () => Object.fromEntries(FOR_TOOLS.flatMap((name) => process.env[name] === undefined ? [] : [[name, process.env[name]]])) as unknown as NodeJS.ProcessEnv

/** The arguments that open `file` as an input. */
export const input = (file: string) => ['-protocol_whitelist', 'file,crypto,data', '-i', `file:${resolve(file)}`]
export const output = (file: string) => `file:${resolve(file)}`

export interface RunOptions {
  signal?: AbortSignal
  timeoutMs?: number
  /** Where the programs are; by default FFMPEG_PATH / FFPROBE_PATH, else the PATH. */
  ffmpeg?: string
  ffprobe?: string
}

/** Runs a program to its end and returns what it printed; stderr is kept to its last 64 KB. */
export function run(command: string, args: string[], { signal, timeoutMs = 600_000 }: RunOptions = {}): Promise<{ stdout: Buffer; stderr: string }> {
  return new Promise((done, fail) => {
    if (signal?.aborted) return fail(new MediaError('aborted'))
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env: toolEnv() })
    const out: Buffer[] = []
    let err = ''
    let reason: MediaErrorCode | null = null
    const stop = (code: MediaErrorCode) => {
      reason = code
      child.kill('SIGKILL')
    }
    const abort = () => stop('aborted')
    const timer = setTimeout(() => stop('timeout'), timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => { err = (err + chunk.toString()).slice(-65_536) })
    const finish = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
    child.on('error', (error: NodeJS.ErrnoException) => {
      finish()
      fail(new MediaError(error.code === 'ENOENT' ? 'ffmpeg_missing' : 'ffmpeg_failed', error.message))
    })
    child.on('close', (code) => {
      finish()
      if (reason) return fail(new MediaError(reason))
      if (code !== 0) return fail(new MediaError('ffmpeg_failed', err.trim().split('\n').slice(-6).join(' | ')))
      done({ stdout: Buffer.concat(out), stderr: err })
    })
  })
}

/** The YUV matrix a video's numbers were written with. Untagged HD is BT.709, as browsers read it. */
export const matrixOf = ({ colorSpace, height }: { colorSpace: string | null; height: number }): 'bt709' | 'bt601' =>
  colorSpace === 'bt709' || (!colorSpace?.startsWith('smpte170') && colorSpace !== 'bt470bg' && height >= 720) ? 'bt709' : 'bt601'

/** A build without a release number (`N-118000-g…`) gets nothing, which is safe everywhere. */
export const queueFlagsFor = (banner: string): string[] => (Number(/^ffmpeg version n?(\d+)\./.exec(banner)?.[1]) >= 7 ? ['-thread_queue_size', '1'] : [])

const queueOptions = new Map<string, Promise<string[]>>()

/**
 * Output options that keep FFmpeg from queueing whole decoded frames between its threads: without them each video
 * being decoded at 1080x1920 held about 70 MB more. FFmpeg 7 and later only; older ones refuse the option.
 */
export function queueArgs(command: string): Promise<string[]> {
  let found = queueOptions.get(command)
  if (!found) {
    found = run(command, ['-version'], { timeoutMs: 15_000 }).then(
      ({ stdout }) => queueFlagsFor(stdout.toString()),
      () => {
        // A missing program is reported by the command that needs it.
        queueOptions.delete(command)
        return []
      },
    )
    queueOptions.set(command, found)
  }
  return found
}

export const ffmpeg = (args: string[], options?: RunOptions) => run(options?.ffmpeg ?? ffmpegPath(), ['-hide_banner', '-nostdin', '-y', ...args], options)

export interface Probe {
  durationMs: number
  sizeBytes: number
  bitrate: number
  /** As shown: a phone's rotation is already applied. 0 without a picture. */
  width: number
  height: number
  fps: number
  videoCodec: string | null
  pixFmt: string | null
  colorSpace: string | null
  colorTransfer: string | null
  audioCodec: string | null
  sampleRate: number
  channels: number
}

interface Stream {
  codec_type: string
  codec_name?: string
  width?: number
  height?: number
  pix_fmt?: string
  color_space?: string
  color_transfer?: string
  avg_frame_rate?: string
  sample_rate?: string
  channels?: number
  duration?: string
  disposition?: { attached_pic?: number }
  side_data_list?: { rotation?: number }[]
}

export async function probe(file: string, options?: RunOptions): Promise<Probe> {
  let data: { streams?: Stream[]; format?: { duration?: string; size?: string; bit_rate?: string } }
  try {
    const { stdout } = await run(options?.ffprobe ?? ffprobePath(), ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', ...input(file)], { timeoutMs: 60_000, ...options })
    data = JSON.parse(stdout.toString())
  } catch (error) {
    if (error instanceof MediaError && error.code !== 'ffmpeg_failed') throw error
    throw new MediaError('bad_media', 'not a readable media file')
  }
  const video = data.streams?.find((stream) => stream.codec_type === 'video' && !stream.disposition?.attached_pic)
  const audio = data.streams?.find((stream) => stream.codec_type === 'audio')
  if (!video && !audio) throw new MediaError('bad_media', 'no picture and no sound')
  const turned = Math.abs(video?.side_data_list?.find((side) => side.rotation !== undefined)?.rotation ?? 0) % 180 === 90
  const [num, den] = (video?.avg_frame_rate ?? '0/1').split('/').map(Number)
  const seconds = Number(data.format?.duration ?? video?.duration ?? audio?.duration ?? 0)
  return {
    durationMs: Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000),
    sizeBytes: Number(data.format?.size ?? 0),
    bitrate: Number(data.format?.bit_rate ?? 0),
    width: (turned ? video?.height : video?.width) ?? 0,
    height: (turned ? video?.width : video?.height) ?? 0,
    fps: den ? num / den : 0,
    videoCodec: video?.codec_name ?? null,
    pixFmt: video?.pix_fmt ?? null,
    colorSpace: video?.color_space ?? null,
    colorTransfer: video?.color_transfer ?? null,
    audioCodec: audio?.codec_name ?? null,
    sampleRate: Number(audio?.sample_rate ?? 0),
    channels: audio?.channels ?? 0,
  }
}
