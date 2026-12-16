import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { designAssetIds, parseDesignDoc, walkNodes } from '@/lib/design-doc'
import { isFontName } from '@/lib/layer-doc'
import { DEMO_CUTOUTS, DEMO_PHOTOS, demoPhotoUrl, isDemoCutout, TEMPLATE_SETS } from '.'

const dir = fileURLToPath(new URL('.', import.meta.url))
const files = readdirSync(dir).filter(file => file.endsWith('.json'))

describe('template sets', () => {
  it('lists every JSON file exactly once under its own slug', () => {
    expect(TEMPLATE_SETS.map(set => `${set.slug}.json`).sort()).toEqual(files.sort())
    expect(new Set(TEMPLATE_SETS.map(set => set.slug)).size).toBe(TEMPLATE_SETS.length)
  })

  it.each(files)('%s is a valid asset-free 4:5 document with available fonts', file => {
    const raw = readFileSync(`${dir}/${file}`, 'utf8')
    const parsed = parseDesignDoc(JSON.parse(raw))
    if ('error' in parsed) throw new Error(`${file}: ${parsed.error}`)
    const { doc } = parsed
    expect(doc.pages.length).toBeGreaterThanOrEqual(1)
    expect(doc.pages.length).toBeLessThanOrEqual(10)
    for (const page of doc.pages) expect([page.width, page.height]).toEqual([1080, 1350])
    expect(raw).not.toContain('assetId')
    expect(designAssetIds(doc)).toEqual([])
    expect(doc.assets).toEqual([])
    const fonts = doc.pages.flatMap(page => walkNodes(page.children))
      .flatMap(node => node.type === 'text' ? node.content.flatMap(p => p.runs.map(run => run.style.fontFamily)) : [])
    expect(fonts.length).toBeGreaterThan(0)
    for (const font of fonts) expect(isFontName(font), font).toBe(true)
  })

  it('has names and descriptions in both languages', () => {
    for (const set of TEMPLATE_SETS) for (const text of [set.name.id, set.name.en, set.description.id, set.description.en]) {
      expect(text.trim().length).toBeGreaterThan(0)
    }
  })

  it('maps demo photos onto photo slots and cutouts onto cutout slots, and every one ships as a file', () => {
    for (const set of TEMPLATE_SETS) {
      const roles = new Map(set.doc.pages.flatMap(page => walkNodes(page.children))
        .flatMap(node => node.type === 'shape' && node.kind !== 'path' ? [[node.id, node.data?.carousely?.role]] : []))
      for (const [id, photo] of Object.entries(set.photos)) expect(roles.get(id), `${set.slug}: ${id}`).toBe(isDemoCutout(photo) ? 'cutout' : 'photo')
      // A cutout without a picture would draw nothing.
      for (const [id, role] of roles) if (role === 'cutout') expect(set.photos[id], `${set.slug}: ${id}`).toBeDefined()
    }
    for (const photo of [...DEMO_PHOTOS, ...DEMO_CUTOUTS]) expect(existsSync(fileURLToPath(new URL(`../../../public${demoPhotoUrl(photo)}`, import.meta.url))), photo).toBe(true)
  })
})
