import { describe, expect, it } from 'vitest'
import { pastedImages } from './paste'

const png = (name = 'image.png') => new File(['x'], name, { type: 'image/png' })
const pasted = (files: File[], text = '', html = '') => pastedImages({
  clipboardData: { files, getData: (type: string) => (type === 'text/plain' ? text : html) } as unknown as DataTransfer,
  preventDefault: () => {},
})?.map((file) => file.name) ?? null

describe('pastedImages', () => {
  // What Safari and Chrome really hand over, read from a private clipboard on 2 Jan 2027.
  it.each([
    ['a screenshot', [png()], '', ''],
    ['an image copied in Chrome', [png()], '', '<meta charset=\'utf-8\'><img src="https://contoh.id/foto.png" alt="Kopi"/>'],
    ['an image copied with its address', [png()], 'https://contoh.id/foto.png', ''],
    ['an image copied with its description', [png()], 'Kopi susu', '<html><body><!--StartFragment--><img src="https://contoh.id/foto.png" alt="Kopi susu"/><!--EndFragment--></body></html>'],
    ['a copied file', [png('image.png')], 'image.png', ''],
  ])('takes %s whole', (_, files, text, html) => {
    expect(pasted(files, text, html)).toEqual(['image.png'])
  })

  it('takes several copied files', () => {
    expect(pasted([png('a.png'), png('b.png')], 'a.png\rb.png')).toEqual(['a.png', 'b.png'])
  })

  it('leaves text that carries a picture of itself as text', () => {
    expect(pasted([png()], 'Harga kopi susu 18 ribu', '<p>Harga kopi susu <b>18 ribu</b></p>')).toBeNull()
    expect(pasted([png()], 'Kopi\t18000', '<table><tr><td>Kopi</td><td>18000</td></tr></table>')).toBeNull()
    expect(pasted([], 'teks biasa')).toBeNull()
    expect(pasted([], 'Promo', '<p>Promo <img src="https://contoh.id/a.png"></p>')).toBeNull()
  })

  it('tells a picture that came only as a link', () => {
    expect(pasted([], '', '<meta charset="utf-8"><img src="https://contoh.id/foto.png" alt="Kopi">')).toEqual([])
  })
})
