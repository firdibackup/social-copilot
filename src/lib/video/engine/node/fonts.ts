/**
 * Fonts for the server render: the TTF Google serves to programs, registered under the catalogue name so that
 * `drawFrame` finds them like the browser does. Kept on disk between renders.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { GlobalFonts } from '@napi-rs/canvas'
import type { VideoDoc } from '../../doc'
import { docFonts, fontCssUrl, type FontNeed } from '../fonts'

export class FontError extends Error {
  constructor(readonly font: string, detail: string) {
    super(`font_unavailable: ${font}: ${detail}`)
    this.name = 'FontError'
  }
}

const registered = new Set<string>()
const key = (need: Pick<FontNeed, 'name' | 'weight'>) => `${need.name}-${need.weight}`

export const defaultFontDir = () => process.env.VIDEO_FONT_DIR || join(tmpdir(), 'carousely-video-fonts')

export function registerFontData(need: Pick<FontNeed, 'name' | 'weight'>, data: Buffer): void {
  if (!GlobalFonts.register(data, need.name)) throw new FontError(need.name, 'the file is not a font')
  registered.add(key(need))
}

async function fetched(url: string): Promise<Response> {
  // The emoji font is 25 MB and the Chinese one 11 MB.
  const response = await fetch(url, { signal: AbortSignal.timeout(90_000) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response
}

async function loadOne(need: Pick<FontNeed, 'name' | 'weight'>, dir: string): Promise<void> {
  if (registered.has(key(need))) return
  const file = join(dir, `${key(need).replace(/[^\w-]+/g, '_')}.ttf`)
  let data = await readFile(file).catch(() => null)
  if (!data) {
    for (let attempt = 1; !data; attempt++) {
      try {
        const css = await (await fetched(fontCssUrl(need))).text()
        const url = css.match(/src: url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/)?.[1]
        if (!url) throw new Error('no font file in the stylesheet')
        data = Buffer.from(await (await fetched(url)).arrayBuffer())
      } catch (error) {
        if (attempt >= 3) throw new FontError(need.name, error instanceof Error ? error.message : 'download failed')
        await new Promise((done) => setTimeout(done, attempt * 1000))
      }
    }
    await mkdir(dir, { recursive: true })
    await writeFile(`${file}.tmp`, data)
    await rename(`${file}.tmp`, file)
  }
  registerFontData(need, data)
}

/** Every font the project's texts use. A font that can't be had fails the render rather than changing its look. */
export async function loadDocFonts(doc: VideoDoc, dir = defaultFontDir()): Promise<void> {
  for (const need of docFonts(doc)) await loadOne(need, dir)
}
