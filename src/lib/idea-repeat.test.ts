import { expect, it } from 'vitest'
import { isRepeat } from './idea-repeat'

const MADE = ['Simpan biji kopi: toples bening atau kantong asli?', 'Cold brew 12 jam: kenapa rasanya lebih halus?', 'Promo Senin']

it('finds the same idea in other words', () => {
  expect(isRepeat('Toples bening atau kantong asli untuk simpan biji kopi?', MADE)).toBe(true)
  expect(isRepeat('Cold brew 12 jam rasanya halus, ini alasannya', MADE)).toBe(true)
  expect(isRepeat('PROMO senin!', MADE)).toBe(true)
})

it('lets a new angle on the same product through', () => {
  expect(isRepeat('Cold brew di rumah tanpa alat mahal', MADE)).toBe(false)
  expect(isRepeat('Biji kopi cepat apek? Cek tanggal sangrainya', MADE)).toBe(false)
  expect(isRepeat('Menu baru untuk hujan', ['Menu'])).toBe(false)
  expect(isRepeat('Apa saja', [])).toBe(false)
})
