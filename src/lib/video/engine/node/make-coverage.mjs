/**
 * Writes `../coverage.json`: which characters each fallback font really has, read from the font files themselves.
 * The editor warns from this table, so run it again when the list of fallback fonts changes:
 *   node src/lib/video/engine/node/make-coverage.mjs
 *
 * A font's characters are stored as `gap,length` pairs in base 36, one pair per run of code points.
 */
import { writeFile } from 'node:fs/promises'

const FAMILIES = [
  'Noto Sans', 'Noto Sans Arabic', 'Noto Sans JP', 'Noto Sans SC', 'Noto Sans KR',
  'Noto Color Emoji', 'Noto Sans Symbols', 'Noto Sans Symbols 2',
]

/** Code points with a glyph, from the cmap table (format 12, else format 4). */
function codePoints(font) {
  const tables = font.readUInt16BE(4)
  let cmap = 0
  for (let i = 0; i < tables; i++) {
    const at = 12 + i * 16
    if (font.toString('latin1', at, at + 4) === 'cmap') cmap = font.readUInt32BE(at + 8)
  }
  const subtables = []
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const offset = cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4)
    subtables.push({ offset, format: font.readUInt16BE(offset) })
  }
  const found = new Set()
  const full = subtables.find((table) => table.format === 12)
  if (full) {
    for (let i = 0; i < font.readUInt32BE(full.offset + 12); i++) {
      const at = full.offset + 16 + i * 12
      const start = font.readUInt32BE(at)
      const end = font.readUInt32BE(at + 4)
      const glyph = font.readUInt32BE(at + 8)
      for (let code = start; code <= end; code++) if (glyph + code - start) found.add(code)
    }
    return found
  }
  const { offset } = subtables.find((table) => table.format === 4)
  const segments = font.readUInt16BE(offset + 6) / 2
  const ends = offset + 14
  const starts = ends + segments * 2 + 2
  const deltas = starts + segments * 2
  const ranges = deltas + segments * 2
  for (let i = 0; i < segments; i++) {
    const start = font.readUInt16BE(starts + i * 2)
    const end = font.readUInt16BE(ends + i * 2)
    const delta = font.readUInt16BE(deltas + i * 2)
    const range = font.readUInt16BE(ranges + i * 2)
    for (let code = start; code <= end && code !== 0xffff; code++) {
      let glyph = range ? font.readUInt16BE(ranges + i * 2 + range + (code - start) * 2) : code
      if (!range || glyph) glyph = (glyph + delta) & 0xffff
      if (glyph) found.add(code)
    }
  }
  return found
}

function packed(codes) {
  const sorted = [...codes].sort((a, b) => a - b)
  const parts = []
  let last = 0
  for (let i = 0; i < sorted.length;) {
    let j = i + 1
    while (j < sorted.length && sorted[j] === sorted[j - 1] + 1) j++
    parts.push((sorted[i] - last).toString(36), (j - i).toString(36))
    last = sorted[j - 1] + 1
    i = j
  }
  return parts.join(',')
}

const table = {}
for (const family of FAMILIES) {
  const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family.replaceAll(' ', '+')}:wght@400`)).text()
  const url = css.match(/src: url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/)?.[1]
  if (!url) throw new Error(`no file for ${family}`)
  const font = Buffer.from(await (await fetch(url)).arrayBuffer())
  const codes = codePoints(font)
  table[family] = packed(codes)
  console.log(family, codes.size, 'characters,', font.length, 'bytes,', url)
}
await writeFile(new URL('../coverage.json', import.meta.url), `${JSON.stringify(table, null, 1)}\n`)
