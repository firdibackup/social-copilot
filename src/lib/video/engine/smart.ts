/**
 * The cuts the editor finds by itself: pauses, beats, joins inside a film, and speed curves.
 * Pauses, beats, joins and the shapes of the curves follow CanCut v0.5.2 (MIT, see fx/LICENSE-CANCUT.txt).
 */
import type { Adjust, VideoDoc } from '../doc'
import { clipSpans } from '../timeline'
import { clamp } from './anim'
import { splitAt } from './arrange'
import type { Range } from './cut'
import { tidyRanges } from './cut'
import { MAX_SPEED, MIN_ITEM_MS, MIN_SPEED, setSpeed, trim } from './edit'

/** One channel of sound. */
export interface Sound { samples: Float32Array; rate: number }

// ---------- Pauses ----------

const QUIET = 10 ** (-38 / 20)
/** Left on both sides of what is said, so no word loses its breath. */
const BREATH_MS = 120

/** Where something is heard, in milliseconds of the file. */
export function loudParts({ samples, rate }: Sound): Range[] {
  const step = Math.round(rate / 50)
  const loud: Range[] = []
  for (let at = 0; at < samples.length; at += step) {
    const end = Math.min(samples.length, at + step)
    let sum = 0
    for (let i = at; i < end; i++) sum += samples[i] ** 2
    if (Math.sqrt(sum / (end - at)) < QUIET) continue
    const fromMs = (at * 1000) / rate
    const last = loud.at(-1)
    if (last && fromMs - last.toMs < 1) last.toMs = (end * 1000) / rate
    else loud.push({ fromMs, toMs: (end * 1000) / rate })
  }
  return loud
}

/** The files whose sound says something: the voice, and films that aren't muted. */
export const spokenFiles = (doc: VideoDoc): string[] => [...new Set(talking(doc).map((one) => one.assetId))]

function talking(doc: VideoDoc) {
  const film = (startMs: number, durationMs: number, media: VideoDoc['clips'][number]['media']) =>
    media.kind === 'video' && media.volume > 0 ? [{ assetId: media.assetId, startMs, durationMs, trimStartMs: media.trimStartMs, speed: media.speed }] : []
  return [
    ...doc.audio.filter((item) => item.role === 'voice').map((item) => ({ ...item, speed: 1 })),
    ...clipSpans(doc).flatMap(({ clip, startMs }) => film(startMs, clip.durationMs, clip.media)),
    ...doc.overlays.flatMap((item) => film(item.startMs, item.durationMs, item.media)),
  ]
}

/** The pauses between the first and the last thing said. `sounds` has what could be read of `spokenFiles`. */
export function pauses(doc: VideoDoc, sounds: ReadonlyMap<string, Sound>, leastMs = 500): Range[] {
  const heard = new Map([...sounds].map(([id, sound]) => [id, loudParts(sound)]))
  const said = tidyRanges(talking(doc).flatMap(({ assetId, startMs, durationMs, trimStartMs, speed }) => {
    // What can't be read counts as talking all through: nothing is cut that wasn't heard to be quiet.
    const parts = heard.get(assetId) ?? [{ fromMs: 0, toMs: Infinity }]
    const at = (ms: number) => startMs + Math.max(0, Math.min(durationMs, (ms - trimStartMs) / speed))
    return parts.map(({ fromMs, toMs }) => ({ fromMs: at(fromMs), toMs: at(toMs) }))
  }))
  return said.slice(1).flatMap((next, i) => {
    const quiet = { fromMs: said[i].toMs, toMs: next.fromMs }
    return quiet.toMs - quiet.fromMs >= leastMs ? [{ fromMs: quiet.fromMs + BREATH_MS, toMs: quiet.toMs - BREATH_MS }] : []
  })
}

// ---------- Beats ----------

const BANDS = 24

/** A fast Fourier transform in place; the length is a power of two. */
function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] }
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = (-2 * Math.PI) / size
    for (let k = 0; k < size / 2; k++) {
      const c = Math.cos(angle * k)
      const s = Math.sin(angle * k)
      for (let a = k; a < n; a += size) {
        const b = a + size / 2
        const x = re[b] * c - im[b] * s
        const y = re[b] * s + im[b] * c
        re[b] = re[a] - x; im[b] = im[a] - y
        re[a] += x; im[a] += y
      }
    }
  }
}

/** How strongly a sound begins, every 10 ms, against what is around it. */
function onsets({ samples, rate }: Sound): Float32Array {
  const hop = Math.round(rate / 100)
  const size = 2 ** Math.round(Math.log2(rate / 47))
  const count = Math.floor(samples.length / hop)
  const hann = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
  const bin = (i: number) => Math.floor((40 * 400 ** (i / BANDS) * size) / rate)
  const bands = Array.from({ length: BANDS }, (_, i) => {
    const from = Math.min(size / 2 - 1, Math.max(1, bin(i)))
    return [from, Math.min(size / 2, Math.max(bin(i + 1), from + 1))] as const
  })
  const re = new Float32Array(size)
  const im = new Float32Array(size)
  let before = new Float32Array(BANDS)
  let now = new Float32Array(BANDS)
  const raw = new Float32Array(count)
  for (let f = 0; f < count; f++) {
    for (let i = 0; i < size; i++) re[i] = (samples[f * hop + i - size / 2] ?? 0) * hann[i]
    im.fill(0)
    fft(re, im)
    bands.forEach(([from, to], band) => {
      let sum = 0
      for (let i = from; i < to; i++) sum += Math.hypot(re[i], im[i])
      now[band] = Math.log(1 + (100 * sum) / (to - from))
      if (f) raw[f] += Math.max(0, now[band] - before[band]) * (band < 6 ? 1.6 : 1)
    })
    ;[before, now] = [now, before]
  }
  const total = new Float64Array(count + 1)
  raw.forEach((value, i) => { total[i + 1] = total[i] + value })
  return raw.map((value, i) => {
    const from = Math.max(0, i - 40)
    const to = Math.min(count, i + 40)
    return Math.max(0, value - (total[to] - total[from]) / Math.max(1, to - from))
  })
}

/** The beats of a song in milliseconds: its tempo first, then the best row of beats at that tempo. */
export function beatsOf(sound: Sound): number[] {
  const start = onsets(sound)
  const n = start.length
  if (n < 100 || start.reduce((most, value) => Math.max(most, value), 0) < 0.5) return []
  const mean = start.reduce((sum, value) => sum + value, 0) / n
  const spread = Math.max(1e-6, Math.sqrt(start.reduce((sum, value) => sum + (value - mean) ** 2, 0) / n))
  const s = start.map((value, i) => (value * 0.5 + (start[Math.max(0, i - 1)] + start[Math.min(n - 1, i + 1)]) * 0.25) / spread)
  // 60 to 200 beats a minute, sooner near 120.
  let period = 50
  let most = -Infinity
  for (let lag = 30; lag <= 100 && lag * 2 < n; lag++) {
    let sum = 0
    for (let i = lag; i < n; i++) sum += s[i] * s[i - lag]
    const fits = (sum / (n - lag)) * Math.exp(-0.5 * (Math.log2(lag / 50) / 0.9) ** 2)
    if (fits > most) { most = fits; period = lag }
  }
  const score = Float32Array.from(s)
  const from = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    let best = 0
    for (let d = Math.floor(period / 2); d <= period * 2 && d <= i; d++) {
      const value = score[i - d] - 100 * Math.log(d / period) ** 2
      if (value > best) { best = value; from[i] = i - d }
    }
    score[i] += best
  }
  let at = n - 1
  for (let i = Math.max(0, n - Math.floor(period * 1.5)); i < n; i++) if (score[i] > score[at]) at = i
  const found: number[] = []
  for (; at >= 0; at = from[at]) found.push(at)
  const hop = Math.round(sound.rate / 100)
  // Where the song is silent there is no beat.
  return found.reverse().filter((i) => sound.samples.subarray(Math.max(0, i - 4) * hop, (i + 12) * hop).some((value) => Math.abs(value) > 0.025)).map((i) => i * 10)
}

/** The beats of a song where they fall in the video. */
export const beatsAt = (item: { startMs: number; durationMs: number; trimStartMs: number }, beats: readonly number[]): number[] =>
  beats.map((ms) => item.startMs + ms - item.trimStartMs).filter((ms) => ms > item.startMs && ms < item.startMs + item.durationMs)

/** Every beat, or every second, fourth… one when there are more than `most`. */
export function thinned(beats: readonly number[], most: number): number[] {
  let every = 1
  while (Math.ceil(beats.length / every) > most) every *= 2
  return beats.filter((_, i) => i % every === 0)
}

/** Moves the end of every clip but the last to the beat nearest to it, as far as its film and what is said allow. */
export function joinsOnBeats(doc: VideoDoc, beats: readonly number[], sourceMs: (id: string) => number | undefined): VideoDoc {
  let next = doc
  for (const { id } of doc.clips.slice(0, -1)) {
    const { startMs, endMs } = clipSpans(next).find((span) => span.clip.id === id)!
    const near = beats.reduce((best, ms) => (Math.abs(ms - endMs) < Math.abs(best - endMs) ? ms : best), Infinity)
    if (near - startMs >= MIN_ITEM_MS && Math.abs(near - endMs) <= 600) next = trim(next, id, 'end', Math.round(near) - endMs, sourceMs(id))
  }
  return next
}

// ---------- Joins inside a film ----------

/** How different two small pictures of the same size are: 0 is the same, 1 is black against white. */
export function difference(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return sum / a.length / 255
}

/** The steps that may hide a join: far more change than in the steps around them. */
export function jumps(steps: readonly number[]): number[] {
  return steps.flatMap((step, i) => {
    const around = [...steps.slice(Math.max(0, i - 4), i), ...steps.slice(i + 1, i + 5)].toSorted((a, b) => a - b)
    const usual = around[Math.floor(around.length / 2)] ?? 0
    return step > 0.06 && step > usual * 2 + 0.02 ? [i] : []
  })
}

/** Cuts the clip at each of these moments of the video. */
export function splitMany(doc: VideoDoc, clipId: string, times: readonly number[], newId: () => string): { doc: VideoDoc; ids: string[] } {
  const ids = [clipId]
  let next = doc
  for (const atMs of times.toSorted((a, b) => a - b)) {
    const made = splitAt(next, [ids[ids.length - 1]], Math.round(atMs), newId)
    if (!made.ids.length) continue
    next = made.doc
    ids.push(...made.ids)
  }
  return { doc: next, ids }
}

// ---------- Speed curves ----------

/** Speed against the place in the film, both from start (0) to end (1). */
export const SPEED_CURVES = {
  montage: [[0, 1], [0.15, 4], [0.4, 4], [0.5, 0.5], [0.6, 0.5], [0.8, 4], [1, 1]],
  hero: [[0, 1], [0.2, 4], [0.4, 0.4], [0.6, 0.4], [0.8, 4], [1, 1]],
  bullet: [[0, 4], [0.35, 4], [0.45, 0.4], [0.6, 0.4], [0.7, 4], [1, 4]],
  jumpCut: [[0, 0.7], [0.3, 0.7], [0.42, 4], [0.58, 4], [0.7, 0.7], [1, 0.7]],
  flashIn: [[0, 4], [0.3, 4], [0.55, 1], [0.75, 0.6], [1, 0.6]],
  flashOut: [[0, 0.6], [0.25, 0.6], [0.45, 1], [0.7, 4], [1, 4]],
} as const satisfies Record<string, readonly (readonly [number, number])[]>
export type SpeedCurve = keyof typeof SPEED_CURVES

const STEPS = 400
const MOST_PIECES = 16

function speedAt(curve: readonly (readonly [number, number])[], place: number): number {
  const i = Math.max(1, curve.findIndex(([to]) => to >= place))
  const [[from, a], [to, b]] = [curve[i - 1], curve[i]]
  return a + (b - a) * ((place - from) / (to - from))
}

/**
 * Lets a film clip speed up and slow down: it becomes a row of short pieces of one speed each, held together as a group.
 * Null when the clip is no film or too short to hold two pieces.
 */
export function speedCurve(doc: VideoDoc, clipId: string, name: SpeedCurve, newId: () => string): { doc: VideoDoc; ids: string[] } | null {
  const clip = doc.clips.find((one) => one.id === clipId)
  if (clip?.media.kind !== 'video') return null
  const { trimStartMs } = clip.media
  const sourceMs = clip.durationMs * clip.media.speed
  // How long the film takes up to each of its places.
  const taken = [0]
  for (let i = 0; i < STEPS; i++) taken.push(taken[i] + 1 / STEPS / speedAt(SPEED_CURVES[name], (i + 0.5) / STEPS))
  const whole = taken[STEPS]

  // First at one speed, which moves everything that hangs on the clip; the pieces then share out that same time.
  const even = setSpeed(doc, clipId, 1 / whole)
  const { startMs, endMs } = clipSpans(even).find((span) => span.clip.id === clipId)!
  const lengthMs = endMs - startMs
  const count = Math.min(MOST_PIECES, Math.floor(lengthMs / (MIN_ITEM_MS * 1.2)))
  if (count < 2) return null
  const cut = splitMany(even, clipId, Array.from({ length: count - 1 }, (_, i) => startMs + (lengthMs * (i + 1)) / count), newId)

  const placeAt = (share: number) => {
    const i = Math.max(1, taken.findIndex((ms) => ms >= share * whole))
    return (i - 1 + (share * whole - taken[i - 1]) / (taken[i] - taken[i - 1])) / STEPS
  }
  const group = newId()
  let from = trimStartMs
  let passed = 0
  const pieces = new Map(cut.ids.map((id) => {
    const { durationMs } = cut.doc.clips.find((one) => one.id === id)!
    const wanted = (placeAt((passed + durationMs) / lengthMs) - placeAt(passed / lengthMs)) * sourceMs
    const speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, wanted / durationMs))
    const piece = { trimStartMs: Math.round(from), speed }
    from += durationMs * speed
    passed += durationMs
    return [id, piece] as const
  }))
  return {
    ids: cut.ids,
    doc: { ...cut.doc, clips: cut.doc.clips.map((one) => { const piece = pieces.get(one.id); return piece && one.media.kind === 'video' ? { ...one, group, media: { ...one.media, ...piece } } : one }) },
  }
}

/** Light and white balance for a picture, from its pixels (`data` as a canvas gives them). After CanCut's `auto_color` (MIT). */
export function autoColor(data: ArrayLike<number>): Adjust {
  const parts: number[][] = [[], [], [], []]
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 200) continue
    const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255]
    parts[0].push(r); parts[1].push(g); parts[2].push(b); parts[3].push(0.2126 * r + 0.7152 * g + 0.0722 * b)
  }
  if (!parts[0].length) return {}
  for (const part of parts) part.sort((a, b) => a - b)
  const at = (i: number, share: number) => parts[i][Math.round((parts[i].length - 1) * share)]
  const [low, mid, high] = [at(3, 0.02), at(3, 0.5), at(3, 0.98)]
  // White first, then the middle; never by much.
  const stops = clamp(Math.min(Math.log2(0.94 / Math.max(high, 0.05)), Math.max(Math.log2(0.46 / Math.max(mid, 0.03)), 0) + 0.25), -0.6, 1.4)
  const gain = 2 ** stops
  const mean = (i: number) => [1, 2, 3, 4, 5, 6, 7, 8, 9].reduce((sum, k) => sum + at(i, k / 10), 0) / 9
  const [r, g, b] = [mean(0), mean(1), mean(2)]
  const found = {
    exposure: stops / 1.5, contrast: clamp((0.9 / Math.max((high - low) * gain, 0.05) - 1) * 0.6, -0.1, 0.45), saturation: 0.08,
    temperature: clamp(((b - r) / Math.max(r + b, 0.05)) * 2, -0.45, 0.45), tint: clamp(((g - (r + b) / 2) / Math.max(g, 0.05)) * 1.6, -0.35, 0.35),
    shadows: clamp((0.28 - mid * gain) * 0.8, 0, 0.3),
  }
  return Object.fromEntries(Object.entries(found).map(([name, value]) => [name, Math.round(value * 100) / 100]).filter(([, value]) => value))
}
