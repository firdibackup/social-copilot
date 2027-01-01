/**
 * The preview's version of the render's loudness step. Pure. The render sets the finished mix to about -14 LUFS
 * with FFmpeg; the preview mixes the same segments, measures them the same way (BS.1770) and turns the whole
 * soundtrack up or down by that amount.
 */
import { addSegment, MONO_LEVEL, type AudioSegment, type Span } from './audio'

export const SAMPLE_RATE = 48_000
export const TARGET_LUFS = -14
export const TARGET_PEAK = -1.5

/** A decoded file at `SAMPLE_RATE`, one array per channel. */
export type Decoded = readonly Float32Array[]

/** One segment as interleaved stereo at its own speed, what FFmpeg decodes for the render. */
export function segmentSource(channels: Decoded, segment: AudioSegment): Float32Array {
  const [left, right = left] = channels
  const level = channels.length === 1 ? MONO_LEVEL : 1
  const first = (segment.trimStartMs * SAMPLE_RATE) / 1000
  const wanted = Math.round((segment.durationMs * SAMPLE_RATE) / 1000)
  const length = Math.max(0, Math.min(wanted, Math.floor((left.length - first) / segment.speed)))
  const out = new Float32Array(length * 2)
  for (let i = 0; i < length; i++) {
    const at = Math.floor(first + i * segment.speed)
    out[i * 2] = left[at] * level
    out[i * 2 + 1] = right[at] * level
  }
  return out
}

/** The soundtrack as the render mixes it, before the loudness step. */
export function mixDecoded(segments: readonly AudioSegment[], speech: readonly Span[], files: (assetId: string) => Decoded | null, totalMs: number): Float32Array {
  const mix = new Float32Array(Math.round((totalMs * SAMPLE_RATE) / 1000) * 2)
  for (const segment of segments) {
    const channels = files(segment.assetId)
    if (channels?.length) addSegment(mix, segmentSource(channels, segment), segment, speech, SAMPLE_RATE)
  }
  return mix
}

/** The two K-weighting filters of BS.1770 at 48 kHz: b0, b1, b2, a1, a2. */
const K_WEIGHTING = [
  [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
  [1, -2, 1, -1.99004745483398, 0.99007225036621],
] as const

/** Integrated loudness in LUFS of interleaved stereo at 48 kHz; -Infinity for silence. */
export function integratedLoudness(samples: Float32Array): number {
  const step = SAMPLE_RATE / 10
  const frames = samples.length / 2
  // The energy of every 100 ms, both channels together.
  const energy = new Float64Array(Math.floor(frames / step))
  for (let channel = 0; channel < 2; channel++) {
    const state = [[0, 0], [0, 0]]
    for (let i = 0; i < energy.length * step; i++) {
      let value: number = samples[i * 2 + channel]
      for (let f = 0; f < 2; f++) {
        const [b0, b1, b2, a1, a2] = K_WEIGHTING[f]
        const z = state[f]
        const out = b0 * value + z[0]
        z[0] = b1 * value - a1 * out + z[1]
        z[1] = b2 * value - a2 * out
        value = out
      }
      energy[Math.floor(i / step)] += value * value
    }
  }
  // 400 ms blocks, one every 100 ms.
  const blocks: number[] = []
  for (let i = 0; i + 4 <= energy.length; i++) blocks.push((energy[i] + energy[i + 1] + energy[i + 2] + energy[i + 3]) / (step * 4))
  const lufs = (power: number) => -0.691 + 10 * Math.log10(power)
  const mean = (list: number[]) => list.reduce((sum, value) => sum + value, 0) / list.length
  const loud = blocks.filter((power) => lufs(power) > -70)
  if (!loud.length) return -Infinity
  const gate = lufs(mean(loud)) - 10
  return lufs(mean(loud.filter((power) => lufs(power) > gate)))
}

/** What the preview multiplies its soundtrack by. Silence, or nearly, is left alone, like in the render. */
export function loudnessGain(integrated: number): number {
  if (!Number.isFinite(integrated) || integrated < -60) return 1
  return Math.min(16, 10 ** ((TARGET_LUFS - integrated) / 20))
}

/** A curve that leaves samples alone and rounds off what would pass the render's peak limit. */
export function peakCurve(points = 4097): Float32Array<ArrayBuffer> {
  const ceiling = 10 ** (TARGET_PEAK / 20)
  const knee = ceiling * 0.8
  return Float32Array.from({ length: points }, (_, i) => {
    const x = (i / (points - 1)) * 2 - 1
    const size = Math.abs(x)
    return size <= knee ? x : Math.sign(x) * (knee + (ceiling - knee) * Math.tanh((size - knee) / (ceiling - knee)))
  })
}
