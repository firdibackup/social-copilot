import { describe, expect, it } from 'vitest'
import { crc32, slideFileName, zipStore } from './zip-store'

const bytes = (text: string) => new TextEncoder().encode(text)

describe('zipStore', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(bytes('123456789'))).toBe(0xcbf43926)
  })

  it('writes readable stored entries and a matching central directory', () => {
    const zip = zipStore([{ name: 'slide-01.png', data: bytes('one') }, { name: 'slide-02.png', data: bytes('second') }])
    const view = new DataView(zip.buffer)
    expect(view.getUint32(0, true)).toBe(0x04034b50)
    const end = zip.length - 22
    expect(view.getUint32(end, true)).toBe(0x06054b50)
    expect(view.getUint16(end + 10, true)).toBe(2)
    const centralStart = view.getUint32(end + 16, true)
    expect(view.getUint32(centralStart, true)).toBe(0x02014b50)
    // Second entry: offset from the central directory points at its local header and data.
    const secondCentral = centralStart + 46 + 'slide-01.png'.length
    const secondOffset = view.getUint32(secondCentral + 42, true)
    expect(view.getUint32(secondOffset, true)).toBe(0x04034b50)
    const data = zip.slice(secondOffset + 30 + 'slide-02.png'.length, secondOffset + 30 + 'slide-02.png'.length + 6)
    expect(new TextDecoder().decode(data)).toBe('second')
  })

  it('marks slides drawn from unsaved edits in the file name', () => {
    expect(slideFileName('02', 'png', true)).toBe('carousely-slide-02-draf.png')
    expect(slideFileName('03', 'jpg', false)).toBe('carousely-slide-03.jpg')
  })

  it('rejects unsafe names', () => {
    expect(() => zipStore([{ name: '', data: bytes('x') }])).toThrow()
    expect(() => zipStore([{ name: 'a\nb', data: bytes('x') }])).toThrow()
  })
})
