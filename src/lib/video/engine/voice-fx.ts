/**
 * Voice changers: deep, robot, telephone and more. Pure arithmetic on samples, so the preview and the render hear the
 * same thing. Ported from CanCut 0.5.2, src/sound.rs and src/audio.rs (MIT, see voice-fx.LICENSE.txt).
 */
import type { VoiceEffect } from '../doc'

const RATE = 48_000
const TAU = Math.PI * 2

/** Semitones each of them moves the voice; the rest keep its pitch. */
const PITCH: Partial<Record<VoiceEffect, number>> = { deep: -4, high: 7, monster: -9, chipmunk: 11, trickster: 4, elf: 6, lofi: -0.4 }

type Coefficients = readonly [b0: number, b1: number, b2: number, a1: number, a2: number]

const angle = (hz: number) => [Math.sin((TAU * hz) / RATE), Math.cos((TAU * hz) / RATE)] as const
const over = (a0: number, ...rest: [number, number, number, number, number]) => rest.map((value) => value / a0) as unknown as Coefficients
function low(hz: number, q: number): Coefficients {
  const [s, c] = angle(hz)
  const al = s / (2 * q)
  return over(1 + al, (1 - c) / 2, 1 - c, (1 - c) / 2, -2 * c, 1 - al)
}
function high(hz: number, q: number): Coefficients {
  const [s, c] = angle(hz)
  const al = s / (2 * q)
  return over(1 + al, (1 + c) / 2, -1 - c, (1 + c) / 2, -2 * c, 1 - al)
}
function peak(hz: number, q: number, db: number): Coefficients {
  const g = 10 ** (db / 40)
  const [s, c] = angle(hz)
  const al = s / (2 * q)
  return over(1 + al / g, 1 + al * g, -2 * c, 1 - al * g, -2 * c, 1 - al / g)
}
/** `m`: 1 lifts what is under `hz`, -1 what is above it. */
function shelf(hz: number, db: number, m: 1 | -1): Coefficients {
  const g = 10 ** (db / 40)
  const [s, c] = angle(hz)
  const k = s * Math.SQRT2 * Math.sqrt(g)
  return over(g + 1 + m * (g - 1) * c + k,
    g * (g + 1 - m * (g - 1) * c + k), m * 2 * g * (g - 1 - m * (g + 1) * c), g * (g + 1 - m * (g - 1) * c - k),
    m * -2 * (g - 1 + m * (g + 1) * c), g + 1 + m * (g - 1) * c - k)
}

function filter(d: Float32Array, ...all: Coefficients[]) {
  for (const [b0, b1, b2, a1, a2] of all) {
    for (const ch of [0, 1]) {
      let z0 = 0
      let z1 = 0
      for (let i = ch; i < d.length; i += 2) {
        const v = d[i]
        const y = b0 * v + z0
        z0 = b1 * v - a1 * y + z1
        z1 = b2 * v - a2 * y
        d[i] = y
      }
    }
  }
}

const scale = (d: Float32Array, by: (frame: number) => number) => { for (let i = 0; i < d.length; i += 2) { const m = by(i / 2); d[i] *= m; d[i + 1] *= m } }
const swing = (hz: number, frame: number) => Math.sin((TAU * hz * frame) / RATE)
const drive = (d: Float32Array, k: number) => { const down = Math.max(1, Math.sqrt(k)); for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * k) / down }

/** The same noise every time, from 0 to 1. */
function noise(seed: number) {
  let r = seed
  return () => { r ^= r << 13; r ^= r >>> 17; r ^= r << 5; return (r >>> 0) / 0xffffffff }
}

function delay(d: Float32Array, seconds: number, back: number, wet: number) {
  const line = new Float32Array(2 * Math.max(1, Math.floor(seconds * RATE + 1e-3)))
  for (let i = 0, k = 0; i < d.length; i++, k = k + 1 === line.length ? 0 : k + 1) {
    const old = line[k]
    line[k] = d[i] + old * back
    d[i] += old * wet
  }
}

/** A room: four combs beside each other and two all-passes. */
function hall(d: Float32Array) {
  const sum = new Float32Array(d.length)
  for (const ch of [0, 1]) {
    for (const [k, n] of [1687, 1601, 2053, 2251].entries()) {
      const line = new Float32Array(n + ch * 23)
      let soft = 0
      for (let i = ch, at = 0; i < d.length; i += 2, at = at + 1 === line.length ? 0 : at + 1) {
        const old = line[at]
        soft += (old - soft) * 0.55
        line[at] = d[i] + soft * (0.86 - k * 0.01)
        sum[i] += old * 0.25
      }
    }
    for (const n of [241, 83]) {
      const line = new Float32Array(n)
      for (let i = ch, at = 0; i < d.length; i += 2, at = at + 1 === n ? 0 : at + 1) {
        const old = line[at]
        const x = sum[i] + old * 0.6
        line[at] = x
        sum[i] = old - x * 0.6
      }
    }
  }
  for (let i = 0; i < d.length; i++) d[i] = d[i] * 0.75 + sum[i] * 0.55
}

/** A delay whose length sways `hz` times a second, `depth` seconds deep. */
function wobble(d: Float32Array, hz: number, depth: number) {
  const src = d.slice()
  const last = src.length / 2 - 1
  for (let i = 0; i <= last; i++) {
    const x = i - (depth * RATE * (1 + swing(hz, i)) + 1)
    if (x < 0) continue
    const j = Math.floor(x)
    const next = Math.min(j + 1, last)
    for (const ch of [0, 1]) d[i * 2 + ch] = src[j * 2 + ch] + (src[next * 2 + ch] - src[j * 2 + ch]) * (x - j)
  }
}

/** The hiss, the pops and the slightly swaying pitch of a record. */
function vinyl(d: Float32Array) {
  wobble(d, 0.55, 0.0011)
  filter(d, high(70, 0.7), low(6200, 0.7))
  const next = noise(0x2545f491)
  let pop = 0
  for (let i = 0; i < d.length; i += 2) {
    const n = next()
    if (n > 0.99994) pop = 0.05
    pop *= -0.82
    const add = pop + (n - 0.5) * 0.005
    d[i] += add
    d[i + 1] += add
  }
}

/** The loudness of each band of the voice shapes a synthesizer that holds these notes. */
function vocoder(d: Float32Array, notes: readonly number[]) {
  const BANDS = 18
  const [b0, a1, a2, voice0, voice1, synth0, synth1, level] = Array.from({ length: 8 }, () => new Float64Array(BANDS))
  for (let i = 0; i < BANDS; i++) {
    const [s, c] = angle(110 * 70 ** (i / (BANDS - 1)))
    const al = s / 9
    b0[i] = al / (1 + al)
    a1[i] = (-2 * c) / (1 + al)
    a2[i] = (1 - al) / (1 + al)
  }
  const phase = notes.map(() => 0)
  const air = noise(0x13579bdf)
  for (let i = 0; i < d.length; i += 2) {
    let synth = 0
    for (let n = 0; n < notes.length; n++) {
      phase[n] = (phase[n] + notes[n] / RATE) % 1
      synth += 2 * phase[n] - 1
    }
    synth = synth / notes.length + (air() - 0.5) * 0.25
    const voice = (d[i] + d[i + 1]) * 0.5
    let out = 0
    for (let k = 0; k < BANDS; k++) {
      const y = b0[k] * voice + voice0[k]
      voice0[k] = voice1[k] - a1[k] * y
      voice1[k] = -b0[k] * voice - a2[k] * y
      const x = Math.abs(y)
      level[k] += (x - level[k]) * (x > level[k] ? 0.02 : 0.0025)
      const z = b0[k] * synth + synth0[k]
      synth0[k] = synth1[k] - a1[k] * z
      synth1[k] = -b0[k] * synth - a2[k] * z
      out += z * level[k]
    }
    d[i] = d[i + 1] = out * 9
  }
}

const HOP = 720
const SEEK = 480
/** `d` stretched `r` times without changing its pitch: grains of 30 ms, each laid where it continues the last one best. */
function stretch(d: Float32Array, r: number, frames: number): Float32Array {
  const length = d.length / 2
  const mono = new Float32Array(length)
  for (let i = 0; i < length; i++) mono[i] = d[i * 2] + d[i * 2 + 1]
  const window = Float64Array.from({ length: HOP * 2 }, (_, i) => 0.5 - 0.5 * Math.cos((TAU * (i + 0.5)) / (HOP * 2)))
  const out = new Float32Array(frames * 2)
  let last: number | null = null
  for (let start = 0; start < frames + HOP; start += HOP) {
    const want = Math.round(start / r) - HOP
    let at = want
    if (last !== null) {
      const next = last + HOP
      const score = (from: number, step: number) => {
        let xy = 0
        let yy = 1e-6
        for (let j = 0; j < HOP; j += step) {
          const y = mono[from + j] ?? 0
          xy += (mono[next + j] ?? 0) * y
          yy += y * y
        }
        return xy / Math.sqrt(yy)
      }
      const best = (from: number, to: number, by: number, step: number) => {
        let [found, top] = [0, -Infinity]
        for (let shift = from; shift <= to; shift += by) { const value = score(want + shift, step); if (value > top) [found, top] = [shift, value] }
        return found
      }
      const coarse = best(-SEEK, SEEK, 8, 8)
      at = want + best(coarse - 7, coarse + 7, 1, 3)
    }
    for (let j = 0; j < HOP * 2; j++) {
      const [to, from] = [start - HOP + j, at + j]
      if (to < 0 || to >= frames || from < 0 || from >= length) continue
      out[to * 2] += d[from * 2] * window[j]
      out[to * 2 + 1] += d[from * 2 + 1] * window[j]
    }
    last = at
  }
  return out
}

/** Stretched first, then read faster or slower by as much: the length stays, the pitch moves. */
export function repitch(d: Float32Array, semitones: number): Float32Array {
  const r = 2 ** (semitones / 12)
  const frames = d.length / 2
  const long = stretch(d, r, Math.ceil(frames * r) + 2)
  const out = new Float32Array(d.length)
  for (let i = 0; i < frames; i++) {
    const j = Math.floor(i * r)
    const k = i * r - j
    for (const ch of [0, 1]) { const a = long[j * 2 + ch] ?? 0; out[i * 2 + ch] = a + ((long[j * 2 + 2 + ch] ?? 0) - a) * k }
  }
  return out
}

const EFFECTS: Record<VoiceEffect, (d: Float32Array) => void> = {
  deep: (d) => filter(d, shelf(200, 3, 1)),
  high: () => {},
  monster: (d) => { drive(d, 2); filter(d, shelf(160, 5, 1), low(5000, 0.7)) },
  robot: (d) => { scale(d, (i) => (0.35 + 0.65 * swing(52, i)) * 1.4); delay(d, 0.009, 0.6, 0.6) },
  echo: (d) => delay(d, 0.28, 0.42, 0.5),
  hall,
  phone: (d) => { filter(d, high(380, 0.8), high(380, 0.8), low(3300, 0.8), low(3300, 0.8)); drive(d, 1.8) },
  megaphone: (d) => { filter(d, high(500, 0.9), low(4200, 1), peak(1800, 1, 8)); drive(d, 5); delay(d, 0.06, 0.2, 0.25) },
  radio: (d) => {
    filter(d, high(250, 0.8), low(3800, 0.7))
    drive(d, 2.5)
    const next = noise(0x12345678)
    for (let i = 0; i < d.length; i += 2) { const n = (next() - 0.5) * 0.012; d[i] += n; d[i + 1] += n }
  },
  underwater: (d) => { filter(d, low(520, 1.2), low(700, 0.8)); scale(d, (i) => 1.3 + 0.35 * swing(3.1, i)) },
  lofi: (d) => {
    filter(d, high(160, 0.8), low(3600, 0.7), low(5000, 0.7))
    drive(d, 1.6)
    // As coarse as a cheap cassette.
    const kept = [0, 0]
    for (let i = 0; i < d.length; i++) {
      if (i % 8 < 2) kept[i % 2] = Math.round(d[i] * 48) / 48
      d[i] = d[i] * 0.55 + kept[i % 2] * 0.45
    }
    vinyl(d)
  },
  electronic: (d) => {
    let phase = 0
    for (let i = 0; i < d.length; i += 2) {
      phase = (phase + 116.5 / RATE) % 1
      const m = (0.4 + 0.75 * (2 * phase - 1)) * 1.5
      for (const ch of [0, 1]) d[i + ch] = Math.max(-1, Math.min(1, d[i + ch] * m))
    }
    filter(d, peak(2400, 1.2, 5))
    delay(d, 0.005, 0.7, 0.7)
    wobble(d, 0.8, 0.0009)
  },
  synth: (d) => vocoder(d, [110, 164.8, 220, 277.2]),
  tremble: (d) => { wobble(d, 6.4, 0.0011); scale(d, (i) => (0.62 + 0.38 * swing(6.4, i)) * 1.25) },
  chipmunk: (d) => filter(d, high(220, 0.7), shelf(4000, 2, -1)),
  trickster: (d) => { drive(d, 1.7); wobble(d, 3.1, 0.0016); delay(d, 0.021, 0.35, 0.45); filter(d, peak(1500, 1.1, 5)) },
  elf: (d) => { filter(d, high(260, 0.7), shelf(5200, 5, -1)); delay(d, 0.13, 0.35, 0.28); hall(d) },
}

/** Interleaved stereo at 48 kHz in, a new one of the same length out. */
export function changeVoice(samples: Float32Array, effect: VoiceEffect): Float32Array {
  const semitones = PITCH[effect]
  const out = semitones ? repitch(samples, semitones) : samples.slice()
  EFFECTS[effect](out)
  return out
}
