import { describe, expect, it } from 'vitest'
import { fitText } from '../design-canvas'
import { walkNodes, type TextNode } from '../design-doc'
import { COVER_SAFE, COVER_SETS, COVER_SIZE, cleanCoverWords, coverDoc, type CoverWords } from './cover-design'

/** Letters of a fixed width: enough to wrap and shrink words the same way everywhere. */
function ruler(): CanvasRenderingContext2D {
  const ctx = {
    font: '', letterSpacing: '0px', fontKerning: 'auto', save() {}, restore() {},
    measureText(text: string) {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(this.font)?.[1] ?? 0)
      return { width: Array.from(text).length * size * 0.56, actualBoundingBoxAscent: size * 0.8, actualBoundingBoxDescent: size * 0.2, fontBoundingBoxAscent: size, fontBoundingBoxDescent: size * 0.25 }
    },
  }
  return ctx as unknown as CanvasRenderingContext2D
}

const LONG: CoverWords = {
  title: 'Pertanggungjawaban pemerintah menaikkan pajak pertambahan nilai barang mewah tahun depan ini', label: 'Kabar ekonomi hari ini ya',
  support: 'Berikut daftar barang yang kena dan yang tidak, supaya kamu tidak salah hitung saat belanja bulan depan nanti ya', number: 'Rp1,2 jt',
}
const CASES: [string, CoverWords][] = [
  ['long words', LONG],
  ['one short title', { title: 'Kopi atau teh?', label: '', support: '', number: '' }],
  ['one endless word', { title: 'M'.repeat(90), label: 'M'.repeat(24), support: 'M'.repeat(110), number: '99999999' }],
]
const texts = (nodes: Parameters<typeof walkNodes>[0]) => walkNodes(nodes).filter((node): node is TextNode => node.type === 'text')
const written = (node: TextNode) => node.content.map((line) => line.runs.map((run) => run.text).join('')).join(' ')

describe('coverDoc', () => {
  for (const set of COVER_SETS) for (const [name, words] of CASES) {
    it(`${set.slug} keeps ${name} inside the middle square`, () => {
      const ctx = ruler()
      const doc = coverDoc({ slug: set.slug, words, owner: { handle: 'toko.panjang.sekali.namanya.x', brand: 'Toko Panjang Sekali' }, tint: null, photo: { id: 'foto', width: 1600, height: 900, focus: { x: 0.9, y: 0.5 } } }, ctx, (family) => family)
      expect(doc.pages).toHaveLength(1)
      expect(doc.pages[0]).toMatchObject(COVER_SIZE)
      const placed = texts(doc.pages[0].children)
      expect(placed.map(written).join('|')).toContain(words.title.slice(0, 5))
      for (const node of placed) {
        const { lines, top } = fitText(ctx, node, (family) => family)
        // The quote mark is a sign, not a word: it may hang a little to the left.
        const slack = written(node) === '“' ? 12 : 0
        expect(node.transform.x, node.name).toBeGreaterThanOrEqual(COVER_SAFE.left - slack)
        expect(node.transform.x + Math.max(...lines.map((line) => line.width)), node.name).toBeLessThanOrEqual(COVER_SAFE.right)
        expect(node.transform.y + top, node.name).toBeGreaterThanOrEqual(COVER_SAFE.top)
        expect(node.transform.y + top + lines.reduce((sum, line) => sum + line.height, 0), node.name).toBeLessThanOrEqual(COVER_SAFE.bottom + 1)
      }
    })
  }

  it('shows nothing of the demo brand on an account without a name', () => {
    for (const set of COVER_SETS) {
      const doc = coverDoc({ slug: set.slug, words: CASES[1][1], owner: { handle: '', brand: '' }, tint: null, photo: null }, ruler(), (family) => family)
      expect(texts(doc.pages[0].children).map(written).join('|'), set.slug).not.toMatch(/kopi ?senja/i)
    }
  })

  it('refuses a template it does not know', () => {
    expect(() => coverDoc({ slug: 'constructor', words: LONG, owner: { handle: '', brand: '' }, tint: null, photo: null }, ruler(), (family) => family)).toThrow('cover_template_missing')
  })
})

it('cleanCoverWords keeps single lines of the allowed length', () => {
  expect(cleanCoverWords({ title: ` Dua\nbaris ${'x'.repeat(200)}`, label: 7, support: null })).toEqual({ title: `Dua baris ${'x'.repeat(80)}`, label: '', support: '', number: '' })
  expect(cleanCoverWords(null).title).toBe('')
})
