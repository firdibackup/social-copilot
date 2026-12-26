/**
 * The server render: FFmpeg decodes, `drawFrame` draws every frame, FFmpeg encodes them with the mixed sound.
 * Frames go through pipes, so nothing but the soundtrack is written to the work folder.
 */
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { rm, writeFile } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'
import { VIDEO_FPS, VIDEO_SIZES } from '../../doc'
import type { RenderInput, RenderVideo } from '../../render'
import { drawFrame } from '../draw'
import { frameCount, frameTimeMs, projectDurationMs } from '../time'
import { loadDocFonts } from './fonts'
import { ffmpegPath, MediaError, output } from './media'
import { mixAudio } from './mix'
import { serverSources } from './sources'

/** Instagram takes Reels from 3 seconds. */
export const MIN_VIDEO_MS = 3000
const PROGRESS_MS = 300

export function encodeArgs(size: { width: number; height: number }, audio: string, outPath: string, threads: string): string[] {
  return [
    '-hide_banner', '-v', 'error', '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${size.width}x${size.height}`, '-r', String(VIDEO_FPS), '-i', 'pipe:0',
    '-i', `file:${audio}`,
    '-map', '0:v:0', '-map', '1:a:0',
    '-vf', 'scale=in_range=full:out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-maxrate', '8M', '-bufsize', '16M', '-profile:v', 'high', '-g', String(VIDEO_FPS * 2),
    '-threads', threads,
    '-c:a', 'aac', '-b:a', '128k', '-ar', '48000', '-ac', '2',
    // Reels wants the index first and no edit lists.
    '-movflags', '+faststart+negative_cts_offsets', '-use_editlist', '0',
    '-f', 'mp4', output(outPath),
  ]
}

async function render({ doc, files, workDir, outPath, coverPath, coverAtMs, ffmpeg, ffprobe, onProgress, signal }: RenderInput): Promise<void> {
  const durationMs = projectDurationMs(doc)
  // Also catches a doc with a broken number, which would otherwise give an empty file.
  if (!(durationMs >= MIN_VIDEO_MS)) throw new MediaError('bad_media', 'the video is shorter than 3 seconds')
  const size = VIDEO_SIZES[doc.ratio]
  const options = { signal, ffmpeg, ffprobe }
  let reported = 0
  const report = (fraction: number, always = false) => {
    if (!always && Date.now() - reported < PROGRESS_MS) return
    reported = Date.now()
    onProgress(fraction)
  }

  report(0, true)
  await loadDocFonts(doc)
  signal.throwIfAborted()
  const audio = await mixAudio(doc, files, workDir, options)
  report(0.06, true)

  const stage = await serverSources(doc, files, size, options)
  const canvas = createCanvas(size.width, size.height)
  const ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D
  const encoder = spawn(ffmpeg || ffmpegPath(), encodeArgs(size, audio, outPath, process.env.VIDEO_ENCODE_THREADS || '2'), { stdio: ['pipe', 'ignore', 'pipe'] })
  let stderr = ''
  let exit: number | string | null = null
  encoder.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-4000) })
  // A broken pipe shows up as the exit below.
  encoder.stdin.on('error', () => {})
  const closed = new Promise<void>((done) => {
    encoder.on('error', (error) => { exit = error.message; done() })
    encoder.on('close', (code) => { exit ??= code; done() })
  })
  const abort = () => encoder.kill('SIGKILL')
  signal.addEventListener('abort', abort, { once: true })
  const failed = () => new MediaError('ffmpeg_failed', stderr.trim().split('\n').slice(-4).join(' | ') || String(exit))

  try {
    const total = frameCount(doc)
    const coverFrame = Math.min(total - 1, Math.max(0, Math.round((coverAtMs * VIDEO_FPS) / 1000)))
    const frameBytes = size.width * size.height * 4
    for (let frame = 0; frame < total; frame++) {
      signal.throwIfAborted()
      if (exit !== null) throw failed()
      const atMs = frameTimeMs(frame)
      await stage.advance(atMs)
      drawFrame(ctx, doc, atMs, stage.sources)
      if (frame === coverFrame) await writeFile(coverPath, await canvas.encode('jpeg', 90))
      // A copy: the pipe sends it later, while the canvas holds the next frame.
      encoder.stdin.write(Buffer.from(canvas.data()))
      if (encoder.stdin.writableLength > frameBytes) await Promise.race([once(encoder.stdin, 'drain'), closed])
      else await new Promise((done) => setImmediate(done))
      report(0.06 + (0.92 * (frame + 1)) / total)
    }
    encoder.stdin.end()
    await closed
    signal.throwIfAborted()
    if (exit !== 0) throw failed()
    report(1, true)
  } finally {
    signal.removeEventListener('abort', abort)
    if (exit === null) encoder.kill('SIGKILL')
    stage.close()
    await rm(audio, { force: true })
  }
}

export const renderVideo: RenderVideo = async (input) => {
  try {
    input.signal.throwIfAborted()
    await render(input)
  } catch (error) {
    // Half a video is no video.
    await Promise.all([rm(input.outPath, { force: true }), rm(input.coverPath, { force: true })])
    if (input.signal.aborted) throw input.signal.reason
    throw error
  }
}
