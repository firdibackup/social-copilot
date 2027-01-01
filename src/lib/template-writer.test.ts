import { describe, expect, it } from 'vitest'
import type { ChatMessage } from './nine-router'
import { parseSlots, parseTemplateSystem, type TemplateSystem } from './template-system'
import { writeTemplateCarousel, type Ask } from './template-writer'

const system: TemplateSystem = parseTemplateSystem({
  background: { kind: 'duotone_photo', tint: '#1e5bff' },
  type: { headline: { look: 'bold sans', case: 'upper' }, body: { look: 'sans', case: 'sentence' } },
  imagery: { kind: 'photo' },
  slots: {
    cover: [{ role: 'headline', words: 5 }, { role: 'sub', words: 8 }],
    isi: [{ role: 'title', words: 3 }, { role: 'body', words: 14 }],
    cta: [{ role: 'headline', words: 4 }, { role: 'body', words: 7 }, { role: 'button', words: 3 }],
  },
  cta_action: 'pill_button',
})!

const outline = {
  versi: 1, interpretasi: 'Penjualan turun.', audiens: 'Penjual online.', hook: 'Orderan turun?', jumlah_slide: 4,
  slide: [
    { no: 1, peran: 'cover', pesan_inti: 'Ada 2 hal yang dicek.', detail_ke_caption: [] },
    { no: 2, peran: 'isi', pesan_inti: 'Pengunjung turun.', detail_ke_caption: [{ id: 'd2a', teks: 'Cek kunjungan.' }] },
    { no: 3, peran: 'isi', pesan_inti: 'Banyak lihat tidak beli.', detail_ke_caption: [] },
    { no: 4, peran: 'cta', pesan_inti: 'Cari masalahnya dulu.', detail_ke_caption: [] },
  ],
  cta: { aksi: 'simpan', catatan: '' }, angka_perlu_cek: [],
}

const slots = {
  versi: 1,
  slide: [
    { no: 1, judul: { teks: 'Kenapa toko saya tiba-tiba lemot?' }, subjudul: { teks: 'Orderan turun mendadak? Cek 2 hal ini dulu.' }, scene: 'A shop owner frowning at a laptop.' },
    // Too long and with an invented number: rewritten.
    { no: 2, judul: { teks: 'Pengunjung makin sedikit' }, isi: { teks: 'Ternyata 70 persen pembeli pergi. Calon pembeli makin jarang sampai ke tokomu, jadi bandingkan kunjungan minggu ini dengan minggu lalu ya.' }, scene: 'An empty shop.' },
    { no: 3, judul: { teks: 'Banyak lihat, tapi tak beli' }, isi: { teks: 'Cek lagi foto, harga, deskripsi, ulasan, dan ongkir. Mungkin pembeli belum cukup yakin.' }, scene: 'A phone with a product page.' },
    { no: 4, judul: { teks: 'Jangan buru-buru tambah iklan!' }, isi: { teks: 'Temukan dulu sumber masalahnya, baru atur strategi.' }, tombol: { teks: 'Simpan dulu' }, scene: 'A notebook.' },
  ],
}

const caption = {
  versi: 1, hook: 'Orderan turun mendadak? Tenang dulu.', paragraf: [{ teks: '1. Cek kunjungan tokomu.', detail: ['d2a'] }],
  cta: 'Simpan postingan ini, lalu cek tokomu.', hashtag: ['#jualanonline', '#umkm', '#tokoonline'],
}

function fakeAsk(): { ask: Ask; calls: ChatMessage[][] } {
  const calls: ChatMessage[][] = []
  const ask: Ask = async (messages) => {
    calls.push(messages)
    const system = typeof messages[0].content === 'string' ? messages[0].content : ''
    const user = typeof messages.at(-1)!.content === 'string' ? messages.at(-1)!.content as string : ''
    if (system.startsWith('You are the outline editor')) return JSON.stringify(outline)
    if (system.startsWith('You write the copy')) return JSON.stringify(slots)
    if (system.startsWith('You write the Instagram caption')) return JSON.stringify(caption)
    if (user.startsWith('Rewrite ONE slot')) return JSON.stringify({ teks: 'Calon pembeli makin jarang sampai ke tokomu. Bandingkan kunjungan minggu ini dengan minggu lalu.', teks_cadangan: 'Bandingkan kunjungan tiap minggu.' })
    throw new Error(`unexpected request: ${user.slice(0, 80)}`)
  }
  return { ask, calls }
}

describe('writeTemplateCarousel', () => {
  it('writes the outline, the slots within their limits and a caption that covers every detail', async () => {
    const { ask, calls } = fakeAsk()
    const result = await writeTemplateCarousel({ topic: 'Kenapa toko saya tiba-tiba lemot?', slides: 4, brand: null, note: null, language: 'id', system, products: [] }, ask)
    expect(calls).toHaveLength(4)
    expect(result.issues).toEqual([])
    const second = parseSlots(result.slides[1].headline)
    expect(second?.slots).toEqual([
      { key: 'judul', text: 'PENGUNJUNG MAKIN SEDIKIT' },
      { key: 'isi', text: 'Calon pembeli makin jarang sampai ke tokomu. Bandingkan kunjungan minggu ini dengan minggu lalu.' },
    ])
    expect(parseSlots(result.slides[3].headline)?.slots.map((slot) => slot.key)).toEqual(['judul', 'isi', 'tombol'])
    expect(result.slides[0].scene).toBe('A shop owner frowning at a laptop.')
    expect(result.caption).toBe('Orderan turun mendadak? Tenang dulu.\n\n1. Cek kunjungan tokomu.\n\nSimpan postingan ini, lalu cek tokomu.\n\n#jualanonline #umkm #tokoonline')
  })

  it('asks for the owner\'s photo wherever a scene shows its subject and keeps only listed ids', async () => {
    const { ask, calls } = fakeAsk()
    const house = { id: 'c5733827-b1ba-4999-be97-db29f64602eb', title: 'Rumah Hiro', description: 'Hunian dua lantai dengan fasad putih.' }
    const withProducts: Ask = async (messages) => {
      const system = typeof messages[0].content === 'string' ? messages[0].content : ''
      if (!system.startsWith('You write the copy')) return ask(messages)
      calls.push(messages)
      return JSON.stringify({ ...slots, slide: slots.slide.map((slide, index) => ({ ...slide, produk: index === 1 ? [house.id, 'karangan'] : [] })) })
    }
    const result = await writeTemplateCarousel({ topic: 'Pulang membawa belanjaan', slides: 4, brand: null, note: null, language: 'id', system, products: [house] }, withProducts)
    const writer = calls.find((messages) => String(messages[0].content).startsWith('You write the copy'))!
    expect(writer[0].content).toContain('Whenever a scene shows one of them, even in passing or under another word (for a housing brand: a house, its facade')
    expect(writer[0].content).not.toContain('show a product only where the slide is about it')
    // One house on every slide, the last one too, from any angle (owner, 2026-12-23).
    expect(writer[0].content).toContain('Every scene that shows the brand\'s own kind of product shows that same one, cover and last slide included, from any angle or distance')
    expect(writer[0].content).toContain('A photo of people or a place that shows another building or product (people in front of some house) is never listed on a slide that shows the main one')
    expect(writer[0].content).toContain('the same subject may return, the same picture never does')
    expect(result.slides.map((slide) => slide.productGroupIds)).toEqual([[], [house.id], [], []])
  })

  it('puts an approved script on the slides word for word', async () => {
    const { ask } = fakeAsk()
    const script = ['Air yang baru mendidih bisa membuat kopimu lebih pahit', 'Tunggu dulu', 'Seduh pelan', 'Coba besok pagi'].map((title) => ({ title, body: `${title}, katanya.` }))
    const result = await writeTemplateCarousel({ topic: 'Kopi pahit', slides: 4, brand: null, note: 'naskah', script, language: 'id', system, products: [] }, ask)
    result.slides.forEach((slide, index) => {
      expect(JSON.stringify(slide)).toContain(script[index].title)
      expect(JSON.stringify(slide)).toContain(script[index].body)
    })
  })

  it('asks for the outline again when the slide count is wrong', async () => {
    const { ask, calls } = fakeAsk()
    let first = true
    const wrapped: Ask = async (messages) => {
      if (first) {
        first = false
        calls.push(messages)
        return JSON.stringify({ ...outline, slide: outline.slide.slice(0, 3) })
      }
      return ask(messages)
    }
    const result = await writeTemplateCarousel({ topic: 'Kenapa toko saya tiba-tiba lemot?', slides: 4, brand: null, note: null, language: 'id', system, products: [] }, wrapped)
    expect(result.slides).toHaveLength(4)
    expect(JSON.stringify(calls[1].at(-1)!.content)).toContain('V1: the outline has 3 slides')
  })

  // Owner, 2026-12-23: Brand › Logo stamps the real logo, so no slide asks the image model for a brand-name box.
  it('never writes the brand name into the template\'s logo box', async () => {
    const { ask } = fakeAsk()
    const labelled = { ...system, label: true, slots: { ...system.slots, cover: [{ role: 'label' as const, words: 2 }, ...system.slots.cover] } }
    const brand = { name: 'Kopi Senja' } as Parameters<typeof writeTemplateCarousel>[0]['brand']
    const result = await writeTemplateCarousel({ topic: 'Kenapa toko saya tiba-tiba lemot?', slides: 4, brand, note: null, language: 'id', system: labelled, products: [] }, ask)
    for (const slide of result.slides) expect(parseSlots(slide.headline)?.slots.map((slot) => slot.key)).not.toContain('label')
    expect(result.slides.map((slide) => slide.headline).join('\n')).not.toContain('Kopi Senja')
  })
})
