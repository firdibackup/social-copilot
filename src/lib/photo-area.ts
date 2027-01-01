import sharp from 'sharp'

/**
 * The owner's real photo on an AI slide (owner, 2 Jan 2027: the house and its rooms came out different on every slide).
 * An image model redraws whatever it is shown, so it never draws the photo: it paints the photo's place in one flat key
 * colour and code puts the photo's own pixels there. Text, shapes, shadows and fades the model laid over that place stay.
 */
export type PhotoKey = 'green' | 'magenta'

export const KEY_HEX: Record<PhotoKey, string> = { green: '#00FF00', magenta: '#FF00FF' }

/** How much of the key colour a pixel holds, 0 to 255: nothing for a neutral one, so white and black fades keep their part. */
const keyPart = (key: PhotoKey, r: number, g: number, b: number) =>
  Math.max(0, key === 'green' ? g - Math.max(r, b) : Math.min(r, b) - g)

const channelsOf = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16))

/** The key colour furthest from the slide's own colours: a green brand gets magenta, or its leaves would turn into photo. */
export function photoKey(colors: string[]): PhotoKey {
  const most = (key: PhotoKey) => Math.max(0, ...colors.filter((hex) => /^#[0-9a-f]{6}$/i.test(hex)).map((hex) => {
    const [r, g, b] = channelsOf(hex)
    return keyPart(key, r, g, b)
  }))
  return most('green') > 40 && most('magenta') < most('green') ? 'magenta' : 'green'
}

export interface PhotoArea { left: number; top: number; width: number; height: number }

/** A pixel this much key (of the area's own key colour) belongs to the area's solid part. */
const SOLID = 0.6
/** Where a fade over the photo ends; higher leaves a pale green band with a hard edge above it. */
const FADE_END = 0.04
/** Less key than this is the noise of a JPEG. */
const FAINT = 0.02
/** A solid patch under this share of the slide is no place for a photo. */
const MIN_AREA = 0.04
/** Areas are found on a copy this wide; the keying itself runs on every pixel. */
const MAP_WIDTH = 280

interface Region extends PhotoArea { pixels: number }

/** Connected patches of `inside` pixels, largest first. */
function regions(inside: Uint8Array, width: number, height: number): Region[] {
  const seen = new Uint8Array(inside.length)
  const found: Region[] = []
  const stack: number[] = []
  for (let start = 0; start < inside.length; start++) {
    if (!inside[start] || seen[start]) continue
    let [left, top, right, bottom, pixels] = [width, height, 0, 0, 0]
    seen[start] = 1
    stack.push(start)
    while (stack.length > 0) {
      const at = stack.pop() as number
      const x = at % width
      const y = (at - x) / width
      pixels++
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y)
      for (const [next, ok] of [[at - 1, x > 0], [at + 1, x < width - 1], [at - width, y > 0], [at + width, y < height - 1]] as const) {
        if (ok && inside[next] && !seen[next]) { seen[next] = 1; stack.push(next) }
      }
    }
    found.push({ left, top, width: right - left + 1, height: bottom - top + 1, pixels })
  }
  return found.sort((one, other) => other.pixels - one.pixels)
}

const overlaps = (one: PhotoArea, other: PhotoArea) =>
  one.left < other.left + other.width && other.left < one.left + one.width && one.top < other.top + other.height && other.top < one.top + one.height

/** Patches whose boxes overlap are one area, split by text or a shape the model laid across it. */
function joined(list: Region[]): Region[] {
  const areas: Region[] = []
  for (const region of list) {
    let area = region
    for (let index = areas.findIndex((other) => overlaps(other, area)); index !== -1; index = areas.findIndex((other) => overlaps(other, area))) {
      const [other] = areas.splice(index, 1)
      const left = Math.min(area.left, other.left)
      const top = Math.min(area.top, other.top)
      area = {
        left, top,
        width: Math.max(area.left + area.width, other.left + other.width) - left,
        height: Math.max(area.top + area.height, other.top + other.height) - top,
        pixels: area.pixels + other.pixels,
      }
    }
    areas.push(area)
  }
  return areas
}

const holds = (area: PhotoArea, x: number, y: number) =>
  x >= area.left && x < area.left + area.width && y >= area.top && y < area.top + area.height

/** How far around an area a JPEG smears the key colour into the background. */
const RIM = 12

/** The plain background an area stands on, read a little way outside it; null on anything but one flat colour. */
function groundAround(data: Buffer, width: number, height: number, area: PhotoArea, key: PhotoKey): number[] | null {
  const ring: number[][] = []
  const add = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const at = (y * width + x) * 3
    if (keyPart(key, data[at], data[at + 1], data[at + 2]) < 16) ring.push([data[at], data[at + 1], data[at + 2]])
  }
  for (const gap of [RIM, RIM + 6]) {
    for (let x = area.left; x < area.left + area.width; x += 4) { add(x, area.top - gap); add(x, area.top + area.height + gap) }
    for (let y = area.top; y < area.top + area.height; y += 4) { add(area.left - gap, y); add(area.left + area.width + gap, y) }
  }
  if (ring.length < 20) return null
  const middle = [0, 1, 2].map((channel) => ring.map((pixel) => pixel[channel]).sort((one, other) => one - other)[ring.length >> 1])
  const same = ring.filter((pixel) => pixel.every((value, channel) => Math.abs(value - middle[channel]) < 20))
  return same.length >= ring.length * 0.6 ? middle : null
}

/** The slide with the photos in the places the model painted in the key colour, top to bottom, left to right; null without such a place. */
export async function placePhotos(slide: Uint8Array, photos: Uint8Array[], key: PhotoKey): Promise<{ bytes: Uint8Array; areas: PhotoArea[] } | null> {
  if (photos.length === 0) return null
  const { data, info } = await sharp(slide).flatten({ background: '#fff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  const { width, height } = info
  const scale = Math.max(1, Math.round(width / MAP_WIDTH))
  const mapWidth = Math.ceil(width / scale)
  const mapHeight = Math.ceil(height / scale)
  const part = (x: number, y: number) => {
    const at = (y * width + x) * 3
    return keyPart(key, data[at], data[at + 1], data[at + 2])
  }
  const map = new Uint8Array(mapWidth * mapHeight)
  for (let y = 0; y < mapHeight; y++) for (let x = 0; x < mapWidth; x++) map[y * mapWidth + x] = part(x * scale, y * scale)
  // The model's key colour is rarely exact (#08F312): what it painted most solidly is the whole photo.
  const strong = map.filter((value) => value > 255 * SOLID * 0.8).sort()
  if (strong.length < MIN_AREA * map.length) return null
  const full = strong[strong.length >> 1]
  const solid = regions(map.map((value) => (value >= full * SOLID ? 1 : 0)), mapWidth, mapHeight)
  const cores = joined(solid).filter((area) => area.pixels >= MIN_AREA * map.length)
  if (cores.length === 0) return null
  // The box of a photo reaches to where its last fade ends, so a fade into the background still shows the photo under it.
  const faint = regions(map.map((value) => (value >= full * FADE_END ? 1 : 0)), mapWidth, mapHeight)
  const boxes = joined(cores.map((core) => {
    const around = cores.length === 1 ? faint.find((area) => overlaps(area, core) && area.pixels >= core.pixels * 0.9) : null
    return around ?? core
  }))
  const areas = boxes.map((box) => {
    const left = Math.max(0, (box.left - 1) * scale)
    const top = Math.max(0, (box.top - 1) * scale)
    return { left, top, width: Math.min(width, (box.left + box.width + 1) * scale) - left, height: Math.min(height, (box.top + box.height + 1) * scale) - top }
  }).sort((one, other) => (Math.abs(one.top - other.top) > height * 0.1 ? one.top - other.top : one.left - other.left))

  const out = Buffer.from(data)
  for (const [index, area] of areas.entries()) {
    const photo = await sharp(photos[index % photos.length]).rotate().flatten({ background: '#fff' }).toColourspace('srgb')
      .resize(area.width, area.height, { fit: 'cover' }).raw().toBuffer()
    // The key colour as painted here, taken out of every pixel by its share and replaced with as much photo.
    const paint = [0, 0, 0]
    let count = 0
    for (let y = area.top; y < area.top + area.height; y += scale) {
      for (let x = area.left; x < area.left + area.width; x += scale) {
        if (Math.abs(part(x, y) - full) > 12) continue
        for (const channel of [0, 1, 2]) paint[channel] += data[(y * width + x) * 3 + channel]
        count++
      }
    }
    const colour = paint.map((sum) => sum / Math.max(1, count))
    const ground = groundAround(data, width, height, area, key)
    const axis = ground ? colour.map((value, channel) => value - ground[channel]) : []
    const length = axis.reduce((sum, value) => sum + value * value, 0)
    for (let y = Math.max(0, area.top - RIM); y < Math.min(height, area.top + area.height + RIM); y++) {
      for (let x = Math.max(0, area.left - RIM); x < Math.min(width, area.left + area.width + RIM); x++) {
        const outside = !holds(area, x, y)
        if (outside && (!ground || areas.some((other) => holds(other, x, y)))) continue
        const at = (y * width + x) * 3
        const amount = keyPart(key, data[at], data[at + 1], data[at + 2]) / full
        if (!ground && amount < FAINT) continue
        const share = amount > 0.94 ? 1 : amount < FAINT ? 0 : amount
        const from = (Math.min(area.height - 1, Math.max(0, y - area.top)) * area.width + Math.min(area.width - 1, Math.max(0, x - area.left))) * 3
        // A pixel between the background and the key colour is a mix of just those two: a rim of the photo.
        let rim = 0
        let mix = 0
        let light = 0
        if (ground && share < 1) {
          const off = ground.map((value, channel) => data[at + channel] - value)
          mix = Math.max(0, Math.min(1, off.reduce((sum, value, channel) => sum + value * axis[channel], 0) / length))
          const rest = off.map((value, channel) => value - mix * axis[channel])
          light = 0.3 * rest[0] + 0.59 * rest[1] + 0.11 * rest[2]
          rim = Math.max(0, Math.min(1, (60 - Math.hypot(...rest)) / 40))
        }
        for (const channel of [0, 1, 2]) {
          const own = share === 1 ? 0 : data[at + channel] - share * colour[channel]
          const keyed = own + share * photo[from + channel]
          const mixed = ground ? (1 - mix) * ground[channel] + light + mix * photo[from + channel] : 0
          out[at + channel] = Math.max(0, Math.min(255, Math.round((1 - rim) * keyed + rim * mixed)))
        }
      }
    }
  }
  return { bytes: new Uint8Array(await sharp(out, { raw: { width, height, channels: 3 } }).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer()), areas }
}
