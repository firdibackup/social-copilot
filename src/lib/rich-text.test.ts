import { describe, expect, it } from 'vitest'
import { boldParts, parseRichText } from './rich-text'

describe('parseRichText', () => {
  it('reads headings, lists and tables, and keeps the rest as text', () => {
    expect(parseRichText([
      '## Perbandingan', 'Baris satu', 'baris dua', '', '- Satu', '  lanjutan', '- Dua', '  - anak', '',
      '| Cara | Rasa |', '| --- | :---: |', '| Tubruk | Pekat |', '| V60 |', '', '#KopiSenja #ColdBrew',
    ].join('\n'))).toEqual([
      { type: 'heading', text: 'Perbandingan' },
      { type: 'text', text: 'Baris satu\nbaris dua' },
      { type: 'list', ordered: false, start: 1, items: ['Satu\nlanjutan', 'Dua\n• anak'] },
      { type: 'table', head: ['Cara', 'Rasa'], rows: [['Tubruk', 'Pekat'], ['V60', '']] },
      { type: 'text', text: '#KopiSenja #ColdBrew' },
    ])
  })

  it('keeps the numbers of a list whose items are a blank line apart', () => {
    expect(parseRichText('1. Satu\n\n2. Dua')).toEqual([
      { type: 'list', ordered: true, start: 1, items: ['Satu'] },
      { type: 'list', ordered: true, start: 2, items: ['Dua'] },
    ])
  })

  it('leaves a table that is still being written, prices and dashes as text', () => {
    expect(parseRichText('| Cara | Rasa |')).toEqual([{ type: 'text', text: '| Cara | Rasa |' }])
    expect(parseRichText('Rp18.000 - Rp32.000\n---')).toEqual([{ type: 'text', text: 'Rp18.000 - Rp32.000\n---' }])
  })
})

it('splits bold text and leaves an unclosed mark', () => {
  expect(boldParts('Pilih **cold brew** ya')).toEqual([
    { text: 'Pilih ', bold: false }, { text: 'cold brew', bold: true }, { text: ' ya', bold: false },
  ])
  expect(boldParts('Pilih **cold')).toEqual([{ text: 'Pilih **cold', bold: false }])
})
