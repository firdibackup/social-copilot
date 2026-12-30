import { loadPageFonts, renderDesignCanvas } from '../design-browser'
import { fontFamilyOf } from '@/components/font-previews'
import { coverDoc, type CoverLook } from './cover-design'

/** The cover drawn in the browser; the worker draws the same with `renderCover`. */

const family = (name: string) => fontFamilyOf(name) ?? 'sans-serif'
/** Large enough for a cover of 1920 high, and no more than a phone can hold. */
const STILL_MAX = 1920

/** `photoUrl`: where the picture of `look.photo` is. `scale` < 1 draws it smaller. */
export async function drawCover(look: CoverLook, photoUrl: string, scale = 1): Promise<HTMLCanvasElement> {
  const ruler = document.createElement('canvas').getContext('2d')
  if (!ruler) throw new Error('canvas_unavailable')
  // Which letters it uses is known once it is laid out, and how large they may be once those are loaded.
  await loadPageFonts(coverDoc(look, ruler, family).pages[0], family)
  return renderDesignCanvas(coverDoc(look, ruler, family), 0, family, scale, () => photoUrl)
}

export const jpegOf = (canvas: HTMLCanvasElement) => new Promise<Blob>((done, stop) => {
  canvas.toBlob((blob) => blob ? done(blob) : stop(new Error('canvas_unavailable')), 'image/jpeg', 0.94)
})

/** A picture of the video's files, held in the browser. */
export interface Still { url: string; width: number; height: number }

async function still(source: CanvasImageSource, width: number, height: number): Promise<Still> {
  const scale = Math.min(1, STILL_MAX / Math.max(width, height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * scale), height: Math.round(height * scale) })
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height)
  return { url: URL.createObjectURL(await jpegOf(canvas)), width: canvas.width, height: canvas.height }
}

export async function stillOfImage(url: string): Promise<Still> {
  const answer = await fetch(url)
  if (!answer.ok) throw new Error('image_unavailable')
  const image = await createImageBitmap(await answer.blob())
  return still(image, image.width, image.height).finally(() => image.close())
}

export const heard = (film: HTMLVideoElement, event: 'loadeddata' | 'seeked') => new Promise<void>((done, stop) => {
  const end = new AbortController()
  const over = (then: () => void) => () => { end.abort(); then() }
  const timer = setTimeout(over(() => stop(new Error('film_unavailable'))), 20_000)
  end.signal.addEventListener('abort', () => clearTimeout(timer))
  film.addEventListener(event, over(done), { signal: end.signal })
  film.addEventListener('error', over(() => stop(new Error('film_unavailable'))), { signal: end.signal })
})

/** A film to take stills of. The canvas may only read it when it was asked for with CORS. */
export async function openFilm(url: string): Promise<HTMLVideoElement> {
  const film = Object.assign(document.createElement('video'), { crossOrigin: 'anonymous', muted: true, playsInline: true, preload: 'auto' })
  const ready = heard(film, 'loadeddata')
  film.src = url
  film.load()
  await ready
  return film
}

export async function stillOfFilm(film: HTMLVideoElement, atMs: number): Promise<Still> {
  const there = heard(film, 'seeked')
  film.currentTime = Math.min(atMs / 1000, Math.max(0, film.duration - 0.05))
  await there
  return still(film, film.videoWidth, film.videoHeight)
}

/** The picture a film shows at `atMs`, as a file of its own. */
export async function photoOfFilm(film: HTMLVideoElement, atMs: number): Promise<Blob> {
  const there = heard(film, 'seeked')
  film.currentTime = Math.min(atMs / 1000, Math.max(0, film.duration - 0.05))
  await there
  const canvas = Object.assign(document.createElement('canvas'), { width: film.videoWidth, height: film.videoHeight })
  canvas.getContext('2d')?.drawImage(film, 0, 0)
  return jpegOf(canvas)
}

/** A picture's pixels, small: enough to tell its light and colours. `atMs` for a film. */
export async function pixelsOf(url: string, atMs?: number): Promise<Uint8ClampedArray> {
  const blob = atMs === undefined ? await fetch(url).then((answer) => answer.blob()) : await openFilm(url).then((film) => photoOfFilm(film, atMs))
  const image = await createImageBitmap(blob)
  const canvas = Object.assign(document.createElement('canvas'), { width: 96, height: 96 })
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0, 96, 96)
  image.close()
  return ctx.getImageData(0, 0, 96, 96).data
}
