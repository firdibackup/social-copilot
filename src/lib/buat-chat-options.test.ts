import { describe, expect, it } from 'vitest'
import { honestReply } from './buat-chat-options'

describe('honestReply', () => {
  const photos = { by: 'auto' as const, list: [{ id: 'a', use: 'original' as const }] }
  const before = [{ label: '', title: 'Kopi pagi', body: 'Isi', visual: 'kopi', photos }]
  const text = [{ ...before[0], title: 'Barista menyapa', visual: 'barista' }]

  it('takes back a picture Mimo did not change', () => {
    expect(honestReply('Teks dan gambar slide 1 sudah kuganti jadi barista.', before, text, 'id')).toBe('Teks slide 1 sudah kuubah. Fotonya masih sama.')
    expect(honestReply('Judulnya kini soal barista. Gambarnya juga kusesuaikan.', before, text, 'id')).toBe('Judulnya kini soal barista. Fotonya masih sama.')
    expect(honestReply('I updated the image.', before, [{ ...before[0], visual: 'barista' }], 'en')).toBe('I changed the picture note of slide 1. The photo is still the same.')
  })

  it('leaves the truth alone', () => {
    const honest = 'Petunjuk gambar slide 1 kuubah. Fotonya tetap yang sekarang, ganti lewat tombol Ganti foto.'
    expect(honestReply(honest, before, text, 'id')).toBe(honest)
    const offer = 'Teksnya sudah kuubah. Mau ganti fotonya juga?'
    expect(honestReply(offer, before, text, 'id')).toBe(offer)
    // Without a photo the AI draws it from the note, and here the photo did change.
    const claim = 'Gambarnya sudah kuganti.'
    expect(honestReply(claim, [{ ...before[0], photos: undefined }], [{ ...text[0], photos: undefined }], 'id')).toBe(claim)
    expect(honestReply(claim, before, [{ ...text[0], photos: { by: 'auto', list: [{ id: 'b', use: 'original' }] } }], 'id')).toBe(claim)
  })
})
