import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { afterEach, expect, it, vi } from 'vitest'
import { migrateLayerDoc } from './design-doc'
import { renderTemplatePages } from './template-render'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const doc = (text: string) => migrateLayerDoc({ v: 1, width: 400, height: 200, layers: [{
  id: 't', kind: 'text', text, x: 0, y: 0, w: 400, h: 200, font: 'Inter', size: 60, weight: 700, color: '#000000', align: 'left', lineHeight: 1.2,
}] }, { id: id(1), pageId: id(2), nodeIds: [id(3)] }, id(4))

/** A font with one letter, 👉, drawn as a full square. */
const EMOJI = Buffer.from('AAEAAAAKAIAAAwAgT1MvMkD2RSsAAAEoAAAAYGNtYXAAHulFAAABkAAAAFBnbHlmKOM0/AAAAegAAAAYaGVhZDGZtCoAAACsAAAANmhoZWEH0QPqAAAA5AAAACRobXR4A+gAAAAAAYgAAAAGbG9jYQAMAAAAAAHgAAAABm1heHAABAAGAAABCAAAACBuYW1lyMHEdAAAAgAAAABOcG9zdAADAAAAAAJQAAAAIAABAAAAAQAAxVjci18PPPUAAwPoAAAAAOdNt7EAAAAA5023sQAAAAAD6APoAAAAAwACAAAAAAAAAAEAAAPoAAAAAAPoAAAAAAPoAAEAAAAAAAAAAAAAAAAAAAABAAEAAAACAAQAAQAAAAAAAgAAAAAAAAAAAAAAAAAAAAAAAwPoAZAABQAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAAAAAAAAAAAPz8/PwAA/////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAD6AAAAAAAAAAAAAMAAAADAAAAHAADAAEAAAAcAAMACgAAADQABAAYAAAAAgACAAAAAP//AAD//wABAAAADAAAAAAAHAAAAAAAAAABAAH0SQAB9EkAAAABAAAAAAAMAAAAAQAAAAAD6APoAAMAADERIRED6APo/BgAAAAEADYAAQAAAAAAAQABAAAAAQAAAAAAAgAHAAEAAwABBAkAAQACAAgAAwABBAkAAgAOAApFUmVndWxhcgBFAFIAZQBnAHUAbABhAHIAAAADAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'base64')

afterEach(() => vi.unstubAllGlobals())

it('draws an emoji the text font lacks, also after a slide without one, and loads its font only then', async () => {
  const asked: string[] = []
  const white = await sharp({ create: { width: 4, height: 2, channels: 3, background: '#fff' } }).png().toBuffer()
  const inter = readFileSync('assets/fonts/Inter-Bold.ttf')
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.startsWith('https://fonts.gstatic.com/')) return new Response(url.includes('Emoji') ? EMOJI : inter)
    asked.push(url)
    return new Response(`src: url(https://fonts.gstatic.com/${url.includes('Emoji') ? 'Emoji' : 'Inter'}.ttf)`)
  })
  await renderTemplatePages(doc('Halo → 1'), [], async () => white)
  expect(asked).toEqual(['https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,700'])

  const [slide] = await renderTemplatePages(doc('👉'), [], async () => white)
  expect(asked.slice(1)).toEqual(['https://fonts.googleapis.com/css2?family=Noto+Color+Emoji'])
  // The middle of the square is black; the box of a missing letter is hollow.
  const { data } = await sharp(slide.full).extract({ left: 15, top: 25, width: 30, height: 20 }).greyscale().raw().toBuffer({ resolveWithObject: true })
  expect(Math.max(...data)).toBeLessThan(40)
})
