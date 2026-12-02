import 'server-only'
import { existsSync } from 'node:fs'
import path from 'node:path'
import sharp, { type OverlayOptions } from 'sharp'
import { IMAGE_FORMATS, type ImageFormat } from './image-options'
import { layoutZone, MARK_ZONES, numberText, type MarkBox, type TemplateMark } from './mark-options'

const FONT_FILE = path.join(process.cwd(), 'assets/fonts/Inter-Bold.ttf')
/** Below this brightness (0–1) the place under a mark counts as dark, and the mark is white. */
const DARK_AREA = 0.5
const LIGHT = '#ffffff'
const DARK = '#16161d'

/** Sizes as shares of the slide's width: small, like a template's own details. */
const HANDLE_SIZE = 0.024
const NUMBER_SIZE = 0.03
const ARROW_WIDTH = 0.06
/** A template's big page number, handle or arrow, part of its design. */
const LARGE_HANDLE_SIZE = 0.034
const LARGE_NUMBER_SIZE = 0.08
const LARGE_ARROW_WIDTH = 0.13
const PROGRESS_WIDTH = 0.2
const PROGRESS_HEIGHT = 0.008
const GAP = 0.025

const escapeMarkup = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const brightness = (red: number, green: number, blue: number) => (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255

interface Drawn {
  width: number
  height: number
  /** The mark in one colour, as PNG. */
  draw: (color: string) => Promise<Buffer>
}

async function textMark(text: string, size: number): Promise<Drawn | null> {
  // Without the font file (a server that was not given it) a text mark is left out rather than set in a stray font.
  if (!existsSync(FONT_FILE)) return null
  const render = (color: string) => sharp({
    text: { text: `<span foreground="${color}">${escapeMarkup(text)}</span>`, font: `Inter Bold ${size}`, fontfile: FONT_FILE, rgba: true, dpi: 72 },
  }).png().toBuffer({ resolveWithObject: true })
  const { info } = await render(LIGHT)
  return { width: info.width, height: info.height, draw: async (color) => (await render(color)).data }
}

function svgMark(width: number, height: number, body: (color: string) => string): Drawn {
  return {
    width,
    height,
    draw: (color) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body(color)}</svg>`)).png().toBuffer(),
  }
}

function arrowMark(slideWidth: number, large: boolean): Drawn {
  const width = Math.round(slideWidth * (large ? LARGE_ARROW_WIDTH : ARROW_WIDTH))
  const height = Math.round(width * 0.5)
  const stroke = Math.max(2, Math.round(width * 0.07))
  const middle = height / 2
  return svgMark(width, height, (color) =>
    `<path d="M ${stroke} ${middle} H ${width - stroke * 1.5} M ${width - height / 2} ${stroke} L ${width - stroke * 1.5} ${middle} L ${width - height / 2} ${height - stroke}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>`)
}

function progressMark(slideWidth: number, index: number, count: number): Drawn {
  const width = Math.round(slideWidth * PROGRESS_WIDTH)
  const height = Math.max(4, Math.round(slideWidth * PROGRESS_HEIGHT))
  const filled = Math.max(height, Math.round((width * index) / count))
  return svgMark(width, height, (color) =>
    `<rect width="${width}" height="${height}" rx="${height / 2}" fill="${color}" fill-opacity="0.3"/><rect width="${filled}" height="${height}" rx="${height / 2}" fill="${color}"/>`)
}

async function drawnFor(mark: TemplateMark, slideWidth: number, slide: { index: number; count: number } | null, handle: string | null): Promise<Drawn | null> {
  const large = mark.size === 'large'
  switch (mark.kind) {
    case 'handle':
      return handle ? textMark(`@${handle.replace(/^@/, '')}`, Math.round(slideWidth * (large ? LARGE_HANDLE_SIZE : HANDLE_SIZE))) : null
    case 'number':
      return slide ? textMark(numberText(mark.format ?? 'padded', slide.index, slide.count), Math.round(slideWidth * (large ? LARGE_NUMBER_SIZE : NUMBER_SIZE))) : null
    case 'arrow':
      return arrowMark(slideWidth, large)
    case 'progress':
      return slide ? progressMark(slideWidth, slide.index, slide.count) : null
  }
}

/** The mean brightness of the slide under a box, from its raw RGB pixels. */
function areaBrightness(pixels: Buffer, slideWidth: number, box: MarkBox): number {
  let total = 0
  let count = 0
  for (let y = box.top; y < box.top + box.height; y += 2) {
    for (let x = box.left; x < box.left + box.width; x += 2) {
      const offset = (y * slideWidth + x) * 3
      total += brightness(pixels[offset], pixels[offset + 1], pixels[offset + 2])
      count += 1
    }
  }
  return count > 0 ? total / count : 1
}

/**
 * The image at the format's exact size with the template's small details stamped where the template has them,
 * each in white on a dark area and near-black on a light one. Returns a PNG, so the slide is compressed only once.
 * Callers pass only the marks this slide gets (marksForSlide).
 */
export async function stampMarks(
  image: Uint8Array, format: ImageFormat, marks: TemplateMark[], slide: { index: number; count: number } | null, handle: string | null,
): Promise<Uint8Array> {
  const { width, height } = IMAGE_FORMATS[format]
  const base = sharp(image).rotate().resize(width, height, { fit: 'cover' }).flatten({ background: '#ffffff' })
  const pixels = await base.clone().removeAlpha().raw().toBuffer()
  const layers: OverlayOptions[] = []
  for (const zone of MARK_ZONES) {
    const drawn = (await Promise.all(marks.filter((mark) => mark.at === zone).map((mark) => drawnFor(mark, width, slide, handle))))
      .filter((item): item is Drawn => item !== null)
    if (drawn.length === 0) continue
    const boxes = layoutZone({ width, height }, zone, drawn, Math.round(width * GAP))
    for (const [index, item] of drawn.entries()) {
      const box = boxes[index]
      if (box.left < 0 || box.top < 0 || box.left + box.width > width || box.top + box.height > height) continue
      const color = areaBrightness(pixels, width, box) < DARK_AREA ? LIGHT : DARK
      layers.push({ input: await item.draw(color), left: box.left, top: box.top })
    }
  }
  if (layers.length === 0) return new Uint8Array(await base.png({ compressionLevel: 1 }).toBuffer())
  return new Uint8Array(await base.composite(layers).png({ compressionLevel: 1 }).toBuffer())
}
