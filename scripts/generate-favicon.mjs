import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

// Run from the project root: node scripts/generate-favicon.mjs
const source = 'public/brand/carousely-mark.webp'
const sizes = [16, 32, 48]
const radiusRatio = 0.22
const paddingRatio = 0.12

// White rounded tile with the mark centred inside; corners outside the tile are fully transparent.
const renderTile = async (size) => {
  const inner = Math.max(1, Math.round(size * (1 - paddingRatio * 2)))
  const offset = Math.round((size - inner) / 2)
  const radius = size * radiusRatio
  const mark = await sharp(source).resize(inner, inner).png().toBuffer()
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${radius}" ry="${radius}" fill="#fff"/></svg>`,
  )
  const tile = await sharp({ create: { width: size, height: size, channels: 4, background: '#ffffff' } })
    .composite([{ input: mark, left: offset, top: offset }])
    .png()
    .toBuffer()
  return sharp(tile).composite([{ input: mask, blend: 'dest-in' }])
}

// BMP/DIB entries also work with Turbopack's ICO decoder (PNG-compressed ICO entries do not).
const images = await Promise.all(sizes.map(async (size) => {
  const rgba = await (await renderTile(size)).ensureAlpha().raw().toBuffer()
  const pixelBytes = size * size * 4
  const maskStride = Math.ceil(size / 32) * 4
  const dib = Buffer.alloc(40 + pixelBytes + maskStride * size)
  dib.writeUInt32LE(40, 0)
  dib.writeInt32LE(size, 4)
  dib.writeInt32LE(size * 2, 8)
  dib.writeUInt16LE(1, 12)
  dib.writeUInt16LE(32, 14)
  dib.writeUInt32LE(pixelBytes, 20)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const from = (y * size + x) * 4
    const row = size - y - 1 // DIB rows are stored bottom-up.
    const to = 40 + (row * size + x) * 4
    dib[to] = rgba[from + 2]
    dib[to + 1] = rgba[from + 1]
    dib[to + 2] = rgba[from]
    dib[to + 3] = rgba[from + 3]
    // AND mask: 1 = transparent, for renderers that ignore the alpha channel.
    if (rgba[from + 3] < 128) dib[40 + pixelBytes + row * maskStride + (x >> 3)] |= 0x80 >> (x & 7)
  }
  return dib
}))
const header = Buffer.alloc(6 + sizes.length * 16)
header.writeUInt16LE(1, 2) // ICO image type.
header.writeUInt16LE(sizes.length, 4)
let offset = header.length
images.forEach((image, index) => {
  const entry = 6 + index * 16
  header[entry] = sizes[index]
  header[entry + 1] = sizes[index]
  header.writeUInt16LE(1, entry + 4)
  header.writeUInt16LE(32, entry + 6)
  header.writeUInt32LE(image.length, entry + 8)
  header.writeUInt32LE(offset, entry + 12)
  offset += image.length
})
await writeFile('src/app/favicon.ico', Buffer.concat([header, ...images]))
await writeFile('src/app/icon.png', await (await renderTile(192)).png().toBuffer())
console.log('Generated rounded Carousely favicon (16, 32, 48 px) and app icon (192 px).')
