import { describe, expect, it } from 'vitest'
import { misread, readNumbers, repairSpoken, shownOf, spokenOf } from './spoken'

describe('spoken numbers', () => {
  it('reads Indonesian numbers the way they are said', () => {
    expect(readNumbers('Rp2.836 lalu 2,485 juta')).toEqual(['dua ribu delapan ratus tiga puluh enam', 'dua koma empat delapan lima'])
    expect(readNumbers('9-2, 25 sampai 30, jam 07.00')).toEqual(['sembilan', 'dua', 'dua puluh lima', 'tiga puluh', 'tujuh'])
    expect(readNumbers('1.000.111 dan 1.115')).toEqual(['satu juta seratus sebelas', 'seribu seratus lima belas'])
  })

  it('splits a line in what is shown and what is said', () => {
    const line = 'Harganya {Rp2,485 juta|dua koma empat delapan lima juta rupiah} per gram'
    expect(shownOf(line)).toBe('Harganya Rp2,485 juta per gram')
    expect(spokenOf(line)).toBe('Harganya dua koma empat delapan lima juta rupiah per gram')
    expect(misread(line)).toEqual([])
    expect(repairSpoken(line)).toBe(line)
  })

  it('drops a reading that says another number, or a broken marker', () => {
    expect(misread('Naik {15 persen|lima puluh persen}')).toEqual(['{15 persen|lima puluh persen}'])
    expect(repairSpoken('Naik {15 persen|lima puluh persen} dan {9-2|sembilan dua}')).toBe('Naik 15 persen dan {9-2|sembilan dua}')
    expect(repairSpoken('Naik {15 persen|lima belas')).toBe('Naik 15 persen')
    expect(repairSpoken('Biasa } saja {')).toBe('Biasa  saja ')
  })
})
