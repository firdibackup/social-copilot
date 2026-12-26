/** The soundtrack: every segment decoded, mixed here with the preview's gains, then set to about -14 LUFS. */
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { VideoDoc } from '../../doc'
import type { RenderFile } from '../../render'
import { audioSegments, gainAt, speechSpans, type AudioSegment } from '../audio'
import { projectDurationMs } from '../time'
import { ffmpeg, input, output, type RunOptions } from './media'

export const SAMPLE_RATE = 48_000
export const TARGET_LUFS = -14
export const TARGET_PEAK = -1.5

/** atempo keeps the pitch; one instance goes no lower than half speed. */
function tempo(speed: number): string[] {
  if (speed === 1) return []
  const steps: number[] = []
  let left = speed
  while (left < 0.5) { steps.push(0.5); left /= 0.5 }
  steps.push(left)
  return steps.map((value) => `atempo=${value.toFixed(5)}`)
}

/** Interleaved stereo float samples of one segment, from its own start. */
async function decode(file: string, segment: AudioSegment, options: RunOptions): Promise<Float32Array> {
  const filters = [...tempo(segment.speed), `aresample=${SAMPLE_RATE}`]
  const { stdout } = await ffmpeg([
    '-v', 'error', '-ss', (segment.trimStartMs / 1000).toFixed(3), '-t', ((segment.durationMs * segment.speed) / 1000).toFixed(3),
    ...input(file), '-vn', '-map', '0:a:0', '-af', filters.join(','), '-ac', '2', '-ar', String(SAMPLE_RATE), '-f', 'f32le', 'pipe:1',
  ], options)
  const bytes = stdout.length - (stdout.length % 8)
  return new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + bytes))
}

function wav(samples: Float32Array): Buffer {
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(3, 20) // 32-bit float
  header.writeUInt16LE(2, 22)
  header.writeUInt32LE(SAMPLE_RATE, 24)
  header.writeUInt32LE(SAMPLE_RATE * 8, 28)
  header.writeUInt16LE(8, 32)
  header.writeUInt16LE(32, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  return Buffer.concat([header, data])
}

export async function mixSamples(doc: VideoDoc, files: Readonly<Record<string, RenderFile>>, options: RunOptions = {}): Promise<{ samples: Float32Array; sounding: boolean }> {
  const total = Math.round((projectDurationMs(doc) * SAMPLE_RATE) / 1000)
  const samples = new Float32Array(total * 2)
  const speech = speechSpans(doc)
  let sounding = false
  for (const segment of audioSegments(doc)) {
    const file = files[segment.assetId]
    // A file that is gone, or a video without a sound track, is simply quiet.
    if (!file || !file.hasAudio) continue
    const source = await decode(file.path, segment, options)
    const offset = Math.round((segment.startMs * SAMPLE_RATE) / 1000)
    const length = Math.min(source.length / 2, total - offset)
    // The gain is worked out every millisecond and followed in between.
    const block = SAMPLE_RATE / 1000
    let from = gainAt(segment, speech, segment.startMs)
    for (let start = 0; start < length; start += block) {
      const to = gainAt(segment, speech, Math.min(segment.startMs + segment.durationMs, segment.startMs + (start + block) / block))
      const end = Math.min(start + block, length)
      for (let i = start; i < end; i++) {
        const gain = from + ((to - from) * (i - start)) / block
        const at = (offset + i) * 2
        samples[at] += source[i * 2] * gain
        samples[at + 1] += source[i * 2 + 1] * gain
      }
      from = to
    }
    if (length > 0) sounding = true
  }
  return { samples, sounding }
}

export interface Loudness { integrated: number; truePeak: number; range: number; threshold: number; offset: number }

export async function measureLoudness(file: string, options: RunOptions = {}): Promise<Loudness> {
  const { stderr } = await ffmpeg([...input(file), '-vn', '-af', `loudnorm=I=${TARGET_LUFS}:TP=${TARGET_PEAK}:LRA=11:print_format=json`, '-f', 'null', '-'], options)
  const json = JSON.parse(stderr.slice(stderr.lastIndexOf('{'), stderr.lastIndexOf('}') + 1))
  return {
    integrated: Number(json.input_i),
    truePeak: Number(json.input_tp),
    range: Number(json.input_lra),
    threshold: Number(json.input_thresh),
    offset: Number(json.target_offset),
  }
}

/** Writes the project's soundtrack to a WAV file in `dir` and returns its path. Silence stays silence. */
export async function mixAudio(doc: VideoDoc, files: Readonly<Record<string, RenderFile>>, dir: string, options: RunOptions = {}): Promise<string> {
  const { samples, sounding } = await mixSamples(doc, files, options)
  const raw = join(dir, 'mix.wav')
  await writeFile(raw, wav(samples))
  if (!sounding) return raw
  const measured = await measureLoudness(raw, options)
  if (!Number.isFinite(measured.integrated) || measured.integrated < -60) return raw
  const set = join(dir, 'mix-loudness.wav')
  await ffmpeg([
    ...input(raw), '-af',
    `loudnorm=I=${TARGET_LUFS}:TP=${TARGET_PEAK}:LRA=11:measured_I=${measured.integrated}:measured_TP=${measured.truePeak}:measured_LRA=${measured.range}:measured_thresh=${measured.threshold}:offset=${measured.offset}:linear=true,aresample=${SAMPLE_RATE}`,
    '-ac', '2', '-c:a', 'pcm_s16le', output(set),
  ], options)
  await rm(raw, { force: true })
  return set
}
