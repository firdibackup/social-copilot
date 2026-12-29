import { describe, expect, it } from 'vitest'
import { parseDesignDoc, walkNodes, type TextNode } from '@/lib/design-doc'
import { applyBrandColors } from '@/lib/template-brand'
import { TEMPLATE_SETS, withPhotos } from '.'
import { COVER_CROPS, COVER_SAFE, COVER_SIGN, COVER_SIZE, fillCover, REEL_COVERS, reelCover } from './reel-covers'

const textsOf = (set: (typeof REEL_COVERS)[number]) =>
  walkNodes(set.doc.pages[0].children).filter((node): node is TextNode => node.type === 'text')
const words = (node: TextNode) => node.content.map(({ runs }) => runs.map(({ text }) => text).join('')).join(' ')

describe('reel covers', () => {
  it('has a cover for every carousel set', () => {
    expect(REEL_COVERS.map(({ slug }) => slug)).toEqual(TEMPLATE_SETS.map(({ slug }) => slug))
    expect(reelCover('tidak-ada')).toBeNull()
  })

  it('keeps the safe area inside every shape Instagram cuts', () => {
    const [x, y, width, height] = COVER_SAFE
    for (const [left, top, w, h] of Object.values(COVER_CROPS)) {
      expect([left <= x, top <= y, x + width <= left + w, y + height <= top + h]).toEqual([true, true, true, true])
    }
  })

  it.each(REEL_COVERS.map((set) => [set.slug, set] as const))('%s is one valid 9:16 page with its words in the safe area', (_, set) => {
    const parsed = parseDesignDoc(JSON.parse(JSON.stringify(set.doc)))
    if ('error' in parsed) throw new Error(parsed.error)
    expect(parsed.doc.pages.map(({ width, height }) => ({ width, height }))).toEqual([COVER_SIZE])
    const [safeX, safeY, safeWidth, safeHeight] = COVER_SAFE
    const [signX, signY, signWidth, signHeight] = COVER_SIGN
    const texts = textsOf(set)
    expect(texts.length).toBeGreaterThan(1)
    for (const node of texts) {
      const { x, y } = node.transform
      const { width, height } = node.box
      expect(x >= safeX && y >= safeY && x + width <= safeX + safeWidth && y + height <= safeY + safeHeight, node.name).toBe(true)
      expect(x < signX + signWidth && x + width > signX && y < signY + signHeight && y + height > signY, `${node.name} under the reel sign`).toBe(false)
      expect(node.box.autoFit.enabled, node.name).toBe(true)
      expect(words(node)).not.toMatch(/geser|→/i)
    }
  })

  it.each(REEL_COVERS.map((set) => [set.slug, set] as const))('%s takes photos and brand colours like its carousel', (slug, set) => {
    const ids = new Set(walkNodes(set.doc.pages[0].children).map(({ id }) => id))
    for (const id of Object.keys(set.photos)) expect(ids.has(id)).toBe(true)
    expect(JSON.stringify(withPhotos(set, (photo) => `asset-${photo}`)).match(/"assetId":"asset-/g)?.length ?? 0).toBe(Object.keys(set.photos).length)

    const tinted = applyBrandColors(set.doc, slug, { utama: '#0F766E', aksen: '#F59E0B' }).doc
    expect(tinted.pages[0]).toMatchObject(COVER_SIZE)
  })

  const fill = (slug: string, words_: Parameters<typeof fillCover>[1]) => {
    const { children } = fillCover(reelCover(slug)!.doc, words_).pages[0]
    return { names: children.map(({ name }) => name), texts: children.filter((node) => node.type === 'text').map(words), children }
  }

  it.each(REEL_COVERS.map(({ slug }) => slug))('%s shows the reel\'s words and none of the demo\'s', (slug) => {
    const bare = fill(slug, { title: 'Stop buang ampas kopi' })
    expect(bare.texts.filter((text) => text !== '“')).toEqual(['Stop buang ampas kopi'])
    expect(bare.names.filter((name) => name.endsWith('(latar)') || name.startsWith('Lencana'))).toEqual([])

    const full = fill(slug, { title: 'Stop buang ampas kopi', label: 'Tips', brand: 'Roti Pagi', handle: 'rotipagi' })
    expect(full.texts).toContain('Stop buang ampas kopi')
    const [safeX, , safeWidth] = COVER_SAFE
    for (const node of full.children) if (node.type === 'text') expect(node.transform.x + node.box.width).toBeLessThanOrEqual(safeX + safeWidth)
  })

  it('shows the number and the price of the title where a set has room for them', () => {
    expect(fill('angka-bicara', { title: '5 cara bikin kopi' }).texts).toEqual(['5', 'cara bikin kopi'])
    expect(fill('angka-bicara', { title: 'Omzet naik 40% sebulan' }).texts).toEqual(['40%', 'Omzet naik 40% sebulan'])
    expect(fill('foto-belah', { title: '3 cara menikmati kopi' }).texts).toEqual(['3', 'Cara menikmati kopi'])
    expect(fill('etalase-produk', { title: 'Es kopi 1 liter Rp45rb' }).texts).toEqual(['Rp45rb', 'Es kopi 1 liter'])
  })
})
