import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { newCredit } from '../defaults'
import type { Clip, TextItem, TextStyle, VideoDoc } from '../doc'
import { drawFrame } from './draw'
import { stillNeeds } from './measure'
import { loadDocFonts } from './node/fonts'
import { softBox } from './soft'
import type { DrawSources } from './sources'
import { clip, doc, text, textStyle, transform } from './test-doc'

const W = 540
const H = 960
/** The shade's own red, which a pixel tends to. */
const SHADE = 11

function canvas(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const made = createCanvas(width, height)
  paint(made.getContext('2d') as unknown as CanvasRenderingContext2D)
  return { source: made as unknown as CanvasImageSource, width, height }
}
const plain = (color: string) => canvas(W, H, (ctx) => { ctx.fillStyle = color; ctx.fillRect(0, 0, W, H) })
/** Dark at the top, white from a third down: a zoom or a pan changes how much of each the words lie on. */
const sky = canvas(W, H, (ctx) => {
  ctx.fillStyle = '#202020'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, H * 0.31, W, H)
})

const pictures: Record<string, ReturnType<typeof plain>> = { white: plain('#ffffff'), dark: plain('#2a2a2a'), middle: plain('#6e6e6e'), sky }
const sources = (over: Partial<DrawSources> = {}): DrawSources => ({
  picture: (assetId) => pictures[assetId] ?? null,
  fontFamily: (name) => name,
  ...over,
})
/** One for all the frames of a test, as a preview and a render keep theirs: each clip is measured once. */
const kept = sources()

const photo = (assetId: string, over: Partial<Clip> = {}) => clip(assetId, { media: { kind: 'image', assetId }, ...over })
const title = (box: TextStyle['box'], over: Partial<ReturnType<typeof text>> = {}) =>
  text('title', { text: 'Pabrik teh tua', transform: { ...transform, y: 0.3 }, style: { ...textStyle, box }, ...over })

function pixel(project: VideoDoc, atMs: number, y: number, given = kept) {
  const made = createCanvas(W, H).getContext('2d')
  drawFrame(made as unknown as CanvasRenderingContext2D, project, atMs, given)
  return made.getImageData(2, Math.round(y * H), 1, 1).data[0]
}
/** How strong the shade is at a height: what it takes of the picture there. */
function shade(project: VideoDoc, atMs: number, y: number, given = kept) {
  const bare = pixel({ ...project, texts: [], captions: { ...project.captions, on: false } }, atMs, y, given)
  return (bare - pixel(project, atMs, y, given)) / (bare - SHADE)
}
const luminance = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
const contrastWithWhite = (value: number) => 1.05 / (luminance(value) + 0.05)

/** Every frame's strength at a height over a stretch of the video. */
const strengths = (project: VideoDoc, y: number, from: number, to: number) =>
  Array.from({ length: Math.round(((to - from) * 30) / 1000) }, (_, i) => shade(project, from + (i * 1000) / 30, y))
const steps = (values: number[]) => values.slice(1).map((value, i) => Math.abs(value - values[i]))

beforeAll(async () => { await loadDocFonts(doc({ texts: [title(softBox())] })) }, 60_000)

describe('the shade follows the picture', () => {
  it('dims a white picture until white letters read, and barely touches a dark or a middle one', () => {
    // A large bold title needs 3:1, and no more than a little over it is taken from the picture.
    const on = (assetId: string) => doc({ clips: [photo(assetId)], texts: [title(softBox())] })
    const contrast = contrastWithWhite(pixel(on('white'), 1000, 0.3))
    expect(contrast).toBeGreaterThanOrEqual(3.1)
    expect(contrast).toBeLessThan(3.5)
    expect(shade(on('dark'), 1000, 0.3)).toBeLessThan(0.13)
    expect(shade(on('middle'), 1000, 0.3)).toBeLessThan(0.13)
    expect(shade(on('white'), 1000, 0.3)).toBeGreaterThan(0.4)
  })

  it('keeps 4.5:1 for letters that are small or thin, and 3:1 for a heavy face of one weight', () => {
    const reads = (style: Partial<TextStyle>, scale = 1) => {
      const words = text('title', { text: 'Pabrik teh tua', transform: { ...transform, y: 0.3, scale }, style: { ...textStyle, box: softBox(), ...style } })
      return contrastWithWhite(pixel(doc({ clips: [photo('white')], texts: [words] }), 1000, 0.3))
    }
    expect(reads({ size: 0.034 })).toBeGreaterThanOrEqual(4.5)
    expect(reads({ weight: 400 })).toBeGreaterThanOrEqual(4.5)
    // Shrunk on the frame, the letters are small whatever their style says.
    expect(reads({ size: 0.08 }, 0.5)).toBeGreaterThanOrEqual(4.5)
    expect(reads({ size: 0.11, font: 'Anton', weight: 400 })).toBeLessThan(3.5)
  })

  it('dims a picture enough for the word being said in yellow', () => {
    const words = [{ text: 'halo', startMs: 0, endMs: 3000 }]
    const captions = { ...doc().captions, on: true, preset: 'karaoke' as const, highlight: '#ffd43b', words, style: { ...textStyle, box: softBox(0.7) } }
    const grey = pixel(doc({ clips: [photo('white')], captions }), 1000, 0.78)
    // Yellow is darker than white, so it asks for more: 3.2:1 against its own luminance.
    const yellow = 0.2126 * luminance(255) + 0.7152 * luminance(212) + 0.0722 * luminance(59)
    expect((yellow + 0.05) / (luminance(grey) + 0.05)).toBeGreaterThanOrEqual(3.1)
  })

  it('dims a small credit only around itself, without darkening the title below it', () => {
    // A credit on a shade, as projects made before the outlined letters have it.
    const made = newCredit('Foto: Midori / CC BY 3.0', 0, 3000)
    const credit = { ...made, transform: { ...made.transform, y: 0.15, opacity: 1 }, style: { ...made.style, size: 0.03, stroke: null, shadow: false, box: softBox() } }
    const on = (texts: TextItem[]) => doc({ clips: [photo('white')], texts })
    const low = title(softBox(), { transform: { ...transform, y: 0.32 } })
    expect(pixel(on([credit]), 1000, 0)).toBe(255)
    expect(pixel(on([credit]), 1000, 0.4)).toBe(255)
    expect(contrastWithWhite(pixel(on([credit]), 1000, 0.15))).toBeGreaterThanOrEqual(4.5)
    expect(Math.abs(pixel(on([credit, low]), 1000, 0.32) - pixel(on([low]), 1000, 0.32))).toBeLessThanOrEqual(2)
    // No light band where the two fades meet: never much lighter than under the title.
    const under = pixel(on([credit, low]), 1000, 0.32)
    for (let y = 0.15; y <= 0.32; y += 0.005) expect(pixel(on([credit, low]), 1000, y)).toBeLessThanOrEqual(under + 6)
  })

  it('leaves a strength the owner chose as it is', () => {
    for (const assetId of ['white', 'dark']) {
      expect(shade(doc({ clips: [photo(assetId)], texts: [title(softBox(0.4))] }), 1000, 0.3)).toBeCloseTo(0.4, 1)
    }
  })

  it('holds one strength while the picture moves', () => {
    const project = doc({ clips: [photo('sky', { durationMs: 4000, motion: 'zoomIn', zoom: 1.4 })], texts: [title(softBox(), { durationMs: 4000 })] })
    // Read on the white part of the picture, just under the letters' own middle.
    const values = strengths(project, 0.34, 200, 3800)
    expect(Math.max(...values) - Math.min(...values)).toBeLessThan(0.02)
  }, 60_000)

  it('eases from one clip to the next, at a cut and through a transition', () => {
    for (const transition of ['none', 'fade'] as const) {
      const project = doc({
        clips: [photo('white', { durationMs: 3000 }), photo('dark', { durationMs: 3000, transition: { kind: transition, durationMs: 500 } }), photo('middle', { id: 'last', durationMs: 3000 })],
        texts: [title(softBox(), { durationMs: 8500 })],
      })
      const made = createCanvas(W, H).getContext('2d')
      // The shade alone, without the picture's own change: its strength from the gradient the frame draws.
      const alphas = Array.from({ length: 8 * 30 }, (_, i) => {
        const atMs = 300 + (i * 1000) / 30
        const stops: number[] = []
        const ctx = made as unknown as CanvasRenderingContext2D
        const gradient = ctx.createLinearGradient.bind(ctx)
        ctx.createLinearGradient = (...args) => {
          const real = gradient(...args)
          const add = real.addColorStop.bind(real)
          real.addColorStop = (offset, color) => {
            stops.push(Number(color.split(',')[3]?.replace(')', '') ?? 0))
            add(offset, color)
          }
          return real
        }
        drawFrame(ctx, project, atMs, kept)
        ctx.createLinearGradient = gradient
        return Math.max(0, ...stops)
      })
      expect(Math.max(...alphas)).toBeGreaterThan(0.4)
      expect(Math.min(...alphas)).toBeLessThan(0.13)
      expect(Math.max(...steps(alphas))).toBeLessThan(0.07)
    }
  }, 60_000)

  it('keeps the shade between two shades while one title hands over to the next', () => {
    const captions = { ...doc().captions, on: true, y: 0.75, words: [{ text: 'halo', startMs: 0, endMs: 6000 }], style: { ...textStyle, box: softBox() } }
    const place = (id: string, y: number, startMs: number) => title(softBox(), { id, startMs, durationMs: 3000, transform: { ...transform, y } })
    // The old title stands a little lower than the new one, so it is the nearer to the subtitles while it goes.
    const project = doc({ clips: [photo('white', { durationMs: 6000 })], texts: [place('one', 0.3, 0), place('two', 0.27, 3000)], captions })
    const between = strengths(project, 0.52, 2000, 4500)
    expect(Math.min(...between)).toBeGreaterThan(0.2)
    expect(Math.max(...steps(between))).toBeLessThan(0.05)
  }, 60_000)

  it('stays to the end after the last subtitle', () => {
    const captions = { ...doc().captions, on: true, words: [{ text: 'halo', startMs: 800, endMs: 1400 }], style: { ...textStyle, box: softBox(0.7) } }
    const project = doc({ clips: [photo('white', { durationMs: 4000 })], captions })
    for (const atMs of [0, 1000, 2500, 3960]) expect(shade(project, atMs, 0.78)).toBeGreaterThan(0.4)
  })

  it('is measured on a video’s stills, and keeps the box’s strength without them', () => {
    const project = doc({ clips: [clip('film', { media: { kind: 'video', assetId: 'film', trimStartMs: 0, speed: 1, volume: 0 } as Clip['media'] })], texts: [title(softBox())] })
    const needs = stillNeeds(project)
    expect(needs.length).toBeGreaterThanOrEqual(5)
    const film = plain('#2a2a2a')
    const video = { picture: () => film }
    expect(shade(project, 1000, 0.3, sources(video))).toBeCloseTo(0.68, 1)
    expect(shade(project, 1000, 0.3, sources({ ...video, still: () => film }))).toBeLessThan(0.13)
  })

  it('asks for no stills when the owner set every strength', () => {
    const media = { kind: 'video', assetId: 'film', trimStartMs: 0, speed: 1, volume: 0 } as Clip['media']
    expect(stillNeeds(doc({ clips: [clip('film', { media })], texts: [title(softBox(0.5))] }))).toEqual([])
  })
})
