import 'server-only'
import { createCanvas, GlobalFonts, loadImage, type Canvas } from '@napi-rs/canvas'
import { drawDesignPage, hugShapes, textPieces, type DesignImages } from './design-canvas'
import { designAssetIds, walkNodes, type DesignDoc, type DesignPage } from './design-doc'
import type { LayerDoc } from './layer-doc'
import { MAX_STORED_BYTES } from './storage-quota-options'
import { fitWords } from './template-fit'
import { pageBackground, templatePageLayers } from './template-slides'

/*
 * Template pages drawn in the worker, with the same Canvas 2D renderer the editor uses (design-canvas), on Skia
 * (@napi-rs/canvas) instead of the browser's. Fonts come from Google Fonts as TTF, which is what it serves a client
 * that isn't a browser; each family and style is fetched once per process.
 */

// design-canvas makes scratch canvases for faded and grouped nodes.
const scratch = globalThis as { OffscreenCanvas?: unknown }
scratch.OffscreenCanvas ??= class { constructor(width: number, height: number) { return createCanvas(width, height) } }

const registered = new Map<string, Promise<void>>()
export const family = (name: string) => name

/** Registers the families, weights and italics `page` uses. */
export async function loadFonts(page: DesignPage): Promise<void> {
  const wanted = new Map<string, Set<string>>()
  for (const node of walkNodes(page.children)) {
    if (node.type !== 'text') continue
    for (const run of node.content.flatMap(paragraph => paragraph.runs)) {
      const key = `${run.style.fontStyle === 'Italic' ? 1 : 0},${run.style.axes.wght}`
      wanted.set(run.style.fontFamily, (wanted.get(run.style.fontFamily) ?? new Set()).add(key))
    }
  }
  await Promise.all([...wanted].flatMap(([name, styles]) => [...styles].map(style => {
    const id = `${name}:${style}`
    let loading = registered.get(id)
    if (!loading) {
      loading = registerFont(name, style).catch(error => {
        registered.delete(id)
        throw error
      })
      registered.set(id, loading)
    }
    return loading
  })))
}

async function registerFont(name: string, style: string): Promise<void> {
  const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(name).replace(/%20/g, '+')}:ital,wght@${style}`
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error(`font_unavailable: ${name} ${style}`)
  const files = [...(await response.text()).matchAll(/src: url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(match => match[1])
  if (files.length === 0) throw new Error(`font_unavailable: ${name} ${style}`)
  for (const file of files) {
    const font = await fetch(file, { signal: AbortSignal.timeout(15_000) })
    if (!font.ok) throw new Error(`font_unavailable: ${name} ${style}`)
    if (!GlobalFonts.register(Buffer.from(await font.arrayBuffer()), name)) throw new Error(`font_unregistered: ${name} ${style}`)
  }
}

/** JPEG of at most MAX_STORED_BYTES, as the browser's toInstagramJpeg stores a slide. */
export async function jpeg(canvas: Canvas): Promise<Buffer> {
  for (const quality of [92, 85, 78, 70]) {
    const bytes = await canvas.encode('jpeg', quality)
    if (bytes.length <= MAX_STORED_BYTES) return bytes
  }
  throw new Error('slide_too_large')
}

export function draw(page: DesignPage, images: DesignImages): Canvas {
  const canvas = createCanvas(page.width, page.height)
  const context = canvas.getContext('2d') as unknown as CanvasRenderingContext2D
  // JPEG has no transparency: a page without a fill would turn black.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, page.width, page.height)
  drawDesignPage(context, page, images, family)
  return canvas
}

export interface RenderedSlide { full: Buffer; background: Buffer; doc: LayerDoc }

/**
 * Each page of `doc` as a slide: the page drawn, its own fill drawn, and its layers (templateSlides in the browser
 * does the same). `photos[i]` names the owner's picture in each photo slot of page i (already in the doc's fills);
 * `bytesOf` reads a picture by asset id.
 */
export async function renderTemplatePages(doc: DesignDoc, photos: readonly Readonly<Record<string, string>>[],
  bytesOf: (assetId: string) => Promise<Uint8Array | null>): Promise<RenderedSlide[]> {
  const ids = designAssetIds(doc)
  const images = new Map(await Promise.all(ids.map(async id => {
    const bytes = await bytesOf(id)
    if (!bytes) throw new Error('template_photo_missing')
    const image = await loadImage(Buffer.from(bytes))
    return [id, { image: image as unknown as CanvasImageSource, width: image.width, height: image.height }] as const
  })))
  const slides: RenderedSlide[] = []
  for (const [index, designed] of doc.pages.entries()) {
    await loadFonts(designed)
    const measure = createCanvas(1, 1).getContext('2d') as unknown as CanvasRenderingContext2D
    const page = hugShapes(measure, fitWords(measure, designed, family), family)
    slides.push({
      full: await jpeg(draw(page, images)),
      background: await jpeg(draw(pageBackground(page), images)),
      doc: templatePageLayers(page, node => textPieces(measure, node, family), nodeId => photos[index]?.[nodeId]),
    })
  }
  return slides
}
