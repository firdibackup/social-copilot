import { plainUrl } from './client'
import { heard, openFilm } from './cover-browser'
import { difference, jumps, type Sound } from './engine/smart'

/** What the smart cuts read from the owner's files, on the owner's own computer. */

const RATE = 24_000

/** The sound of a file in one channel; null when it has none or can't be read. */
export async function listen(url: string): Promise<Sound | null> {
  try {
    const answer = await fetch(url)
    if (!answer.ok) return null
    const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await answer.arrayBuffer())
    const samples = Float32Array.from(buffer.getChannelData(0))
    for (let side = 1; side < buffer.numberOfChannels; side++) buffer.getChannelData(side).forEach((value, i) => { samples[i] += value })
    if (buffer.numberOfChannels > 1) samples.forEach((value, i) => { samples[i] = value / buffer.numberOfChannels })
    return { samples, rate: buffer.sampleRate }
  } catch {
    return null
  }
}

const SIDE = 24
/** A join is found to within this many milliseconds of the film. */
const CLOSE_MS = 25

/** The moments of a film, between two of its own times, at which another shot begins. */
export async function joinsOfFilm(signedUrl: string, fromMs: number, toMs: number): Promise<number[]> {
  const film = await openFilm(plainUrl(signedUrl))
  const canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE })
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('canvas_unavailable')
  const look = async (ms: number) => {
    const there = heard(film, 'seeked')
    film.currentTime = ms / 1000
    await there
    context.drawImage(film, 0, 0, SIDE, SIDE)
    return context.getImageData(0, 0, SIDE, SIDE).data.filter((_, i) => i % 4 !== 3)
  }
  try {
    const step = Math.max(200, (toMs - fromMs) / 300)
    const times: number[] = []
    for (let ms = fromMs + 1; ms < toMs; ms += step) times.push(ms)
    const pictures: Uint8ClampedArray[] = []
    for (const ms of times) pictures.push(await look(ms))
    const steps = times.slice(1).map((_, i) => difference(pictures[i], pictures[i + 1]))
    const found: number[] = []
    for (const i of jumps(steps)) {
      let [a, b] = [times[i], times[i + 1]]
      let [before, after] = [pictures[i], pictures[i + 1]]
      while (b - a > CLOSE_MS) {
        const middle = (a + b) / 2
        const picture = await look(middle)
        if (difference(before, picture) > difference(picture, after)) [b, after] = [middle, picture]
        else [a, before] = [middle, picture]
      }
      // What changed bit by bit over the whole step was a movement or a fade, not a join.
      if (difference(before, after) > steps[i] * 0.6) found.push(b)
    }
    return found
  } finally {
    film.removeAttribute('src')
    film.load()
  }
}
