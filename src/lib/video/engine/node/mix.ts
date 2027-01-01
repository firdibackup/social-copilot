/** The soundtrack: every segment decoded, mixed here with the preview's gains, then set to about -14 LUFS. */
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { VideoDoc } from '../../doc'
import type { RenderFile } from '../../render'
import { addSegment, audioSegments, speechSpans, type AudioSegment } from '../audio'
import { SAMPLE_RATE, TARGET_LUFS, TARGET_PEAK } from '../loudness'
import { projectDurationMs } from '../time'
import { changeVoice } from '../voice-fx'
import { ffmpeg, input, output, type RunOptions } from './media'

export { SAMPLE_RATE, TARGET_LUFS, TARGET_PEAK }

/**
 * How early, in ms, atempo plays what it stretched, by speed: measured with FFmpeg on 48 kHz bursts, where
 * single bursts stray up to 40 ms from these.
 */
const EARLY_MS: ReadonlyArray<readonly [speed: number, ms: number]> = [[0.25, 94], [0.3, 92], [0.4, 65], [0.5, 38], [0.6, 31], [0.75, 23], [0.9, 22], [1.25, 15], [2, 12], [4, 7]]

export function earlyMs(speed: number): number {
  if (speed === 1) return 0
  const next = EARLY_MS.findIndex(([at]) => at >= speed)
  if (next <= 0) return EARLY_MS.at(next)![1]
  const [[from, low], [to, high]] = [EARLY_MS[next - 1], EARLY_MS[next]]
  return Math.round(low + ((high - low) * (speed - from)) / (to - from))
}

/** atempo keeps the pitch; one instance goes no lower than half speed. What it plays early is put back. */
function tempo(speed: number): string[] {
  if (speed === 1) return []
  const steps: number[] = []
  let left = speed
  while (left < 0.5) { steps.push(0.5); left /= 0.5 }
  steps.push(left)
  // Its window is a number of samples, so the offset is only the measured one at this rate.
  return [`aresample=${SAMPLE_RATE}`, ...steps.map((value) => `atempo=${value.toFixed(5)}`), `adelay=${earlyMs(speed)}:all=1`]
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
    if (addSegment(samples, segment.effect ? changeVoice(source, segment.effect) : source, segment, speech, SAMPLE_RATE)) sounding = true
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

/** Full scale, where the encoder would cut a wave flat. */
const FULL = 1

/**
 * A mix louder than full scale turned down to half of it: it is set to the target afterwards anyway, and
 * FFmpeg cannot measure what is louder than 0 LUFS.
 */
function withinScale(samples: Float32Array): Float32Array {
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  return peak > FULL ? samples.map((sample) => (sample * 0.5) / peak) : samples
}

/** Holds the peaks under the target, which the linear gain alone does not; quieter sound passes untouched. */
const LIMITER = `alimiter=limit=${(10 ** (TARGET_PEAK / 20)).toFixed(6)}:attack=5:release=50:level=false`

/** Writes the project's soundtrack to a WAV file in `dir` and returns its path. Silence stays silence. */
export async function mixAudio(doc: VideoDoc, files: Readonly<Record<string, RenderFile>>, dir: string, options: RunOptions = {}): Promise<string> {
  const { samples, sounding } = await mixSamples(doc, files, options)
  const raw = join(dir, 'mix.wav')
  await writeFile(raw, wav(withinScale(samples)))
  if (!sounding) return raw
  const measured = await measureLoudness(raw, options)
  if (!Number.isFinite(measured.integrated) || measured.integrated < -60) return raw
  const set = join(dir, 'mix-loudness.wav')
  await ffmpeg([
    ...input(raw), '-af',
    `loudnorm=I=${TARGET_LUFS}:TP=${TARGET_PEAK}:LRA=11:measured_I=${measured.integrated}:measured_TP=${measured.truePeak}:measured_LRA=${measured.range}:measured_thresh=${measured.threshold}:offset=${measured.offset}:linear=true,aresample=${SAMPLE_RATE},${LIMITER}`,
    '-ac', '2', '-c:a', 'pcm_s16le', output(set),
  ], options)
  await rm(raw, { force: true })
  return set
}
