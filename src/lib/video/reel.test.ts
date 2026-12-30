import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
import type { BoostStory } from '../boost-script'
import { writerCompletion } from '../content-ai'
import { textHeight } from './defaults'
import { BACKDROP_BRIGHTNESS, type ReelCard } from './reel-cards'
import type { MediaHit } from './options'
import { captionPages, saidByTitle } from './engine/captions'
import { buildReelDoc, cardsMax, fillSpeed, filmShare, STILL_MS, type ReelPart, type ReelVisual, wholeNames } from './reel-doc'
import { parseReelPicks } from './reel-judge'
import { buildReelMessages, reelSourceLabel } from './reel-prompt'
import { closeReel, isGriefOrCrime, nameProduct, parseReelAnswer, reelFaults, reelIssues, reviseReelScript, settleReel, shortenReel, unknownNumbers, writeReelScript } from './reel-script'
import { sharpHit, uprightPart } from './reel-search'
import { SUPER_PRESETS } from './presets'
import { closerPoint, crowdedCards, pointAt } from './reel-visuals'
import { clipSpans, docAssetIds, docDurationMs } from './timeline'
import { parseVideoDoc } from './validate'

vi.mock('../content-ai', () => ({ writerCompletion: vi.fn() }))

const story: BoostStory = {
  title: 'Harga kopi naik 12,5 persen', summary: 'Kedai kecil mulai menaikkan harga.', url: 'https://berita.test/kopi', source: 'Berita Uji', date: '15 Desember 2026',
  article: 'Harga biji kopi naik menjadi Rp1.500.000 per karung pada 2026.',
}
const line = 'Harga biji kopi naik {12,5 persen|dua belas koma lima persen} dan kedai kecil ikut merasakan'
const shown = 'Harga biji kopi naik 12,5 persen dan kedai kecil ikut merasakan'
const answer = (extra = '') => JSON.stringify({
  sensitif: false, caption: 'Kopi makin mahal.',
  adegan: Array.from({ length: 6 }, (_, index) => ({
    suara: [`Harga kopi naik ${extra}, modal ikut membesar`.replace(' ,', ','), line, line, line, line, 'Menurut Berita Uji, kedai kecil mulai menaikkan harga. Kedaimu ikut naik?'][index],
    teks_layar: ['KOPI MAKIN MAHAL', 'Modal naik', 'Biji kopi', 'Kedai kecil', 'Harga baru', 'Naik di kedai'][index], gerak: 'panLeft', transisi: ['fade', 'zoom', 'glitch', 'spin', 'melayang', 'slideUp'][index],
    visual: { jenis: index === 4 ? 'gambar_ai' : 'commons_foto', kata_kunci: ['coffee beans', 'coffee beans', 'cafe'], adegan_ai: 'kedai kopi' },
    kartu: { jenis: 'kalimat', teks: 'Modal kedai ikut membesar', sorot: 'ikut membesar' },
  })),
})
const signal = new AbortController().signal

describe('reel script', () => {
  it('finds numbers the story does not have, however they are written', () => {
    expect(unknownNumbers('Naik 12.5 persen jadi 1,5 juta di 2026, ada 3 hal', story)).toEqual([])
    expect(unknownNumbers('Naik 40 persen dan 2030', story)).toEqual(['40', '2030'])
    expect(unknownNumbers('Selasa, 15 Desember', { ...story, date: '', article: 'Selasa (15/12)' })).toEqual([])
  })

  it('reads the scenes and always names the source in the caption', () => {
    const script = parseReelAnswer(answer(), story, 'id')
    expect(script.scenes).toHaveLength(6)
    expect(script.scenes[0]).toMatchObject({ onScreen: 'Kopi makin mahal', queries: ['coffee beans', 'cafe'], motion: 'panLeft', picture: 'commons_foto' })
    expect(script.scenes[1]).toMatchObject({ voice: shown, say: line })
    // None into the first, two loud ones at most, and an unknown one becomes a fade.
    expect(script.scenes.map((scene) => scene.transition)).toEqual(['none', 'zoom', 'glitch', 'fade', 'fade', 'slideUp'])
    expect(script.caption).toContain(story.url)
    expect(reelIssues(script, story, 'id')).toEqual([])
    expect(() => parseReelAnswer('maaf, tidak bisa', story, 'id')).toThrow()
  })

  it('never shows a {shown|spoken} marker in a title or the caption', () => {
    const marked = JSON.parse(answer())
    marked.caption = 'Naik {12,5 persen|dua belas koma lima persen}.'
    marked.adegan[1].teks_layar = 'Harga kopi per karung {2026|dua ribu dua puluh enam}'
    const script = parseReelAnswer(JSON.stringify(marked), story, 'id')
    expect(script.scenes[1].onScreen).toBe('Harga kopi per karung 2026')
    expect(script.caption).toMatch(/^Naik 12,5 persen\./)
  })

  it('lets no marker through anywhere a viewer reads, also a broken one', () => {
    const marked = JSON.parse(answer())
    marked.caption = 'Naik {12,5 persen|dua belas.'
    marked.adegan = marked.adegan.map((one: { visual: object }) => ({
      ...one, teks_layar: 'Karung {2026|dua ribu', pemilik_angka: '{BPS|be pe es}', kartu: { jenis: 'angka', angka: '{12,5%|dua belas}', satuan: '', label: 'Naik {2026|dua ribu' },
      visual: { ...one.visual, produk: '{CT125|ce te}', kata_kunci: ['{kopi|kopi}'], adegan_ai: 'A {sack|x' },
    }))
    const script = parseReelAnswer(JSON.stringify(marked), story, 'id')
    const texts: string[] = []
    // `say` alone keeps its markers: the voice reads the other half of them.
    JSON.stringify(script, (key, value: unknown) => { if (typeof value === 'string' && key !== 'say') texts.push(value); return value })
    expect(texts.filter((text) => /[{|}]/.test(text))).toEqual([])
    expect(script.scenes[1]).toMatchObject({ onScreen: 'Karung 2026', product: 'CT125' })
  })

  it('knows a story about one product, from the writer or from its scenes', () => {
    const product = (title: string, utama: string | undefined, ...named: string[]) => {
      const told = JSON.parse(answer())
      if (utama !== undefined) told.produk_utama = utama
      told.adegan = told.adegan.map((one: { visual: object }, index: number) => ({ ...one, visual: { ...one.visual, produk: named[index] ?? '' } }))
      return parseReelAnswer(JSON.stringify(told), { ...story, title }, 'id').product
    }
    expect(product('Harga Honda CT125 2027', 'Honda CT125')).toBe('Honda CT125')
    expect(product('Harga Honda CT 125 2027', '', 'Honda CT125', '', 'CT125')).toBe('CT125')
    // A name the news doesn't have, two products side by side, and no product at all.
    expect(product('Harga motor matic 2027', 'Honda CT125')).toBeUndefined()
    expect(product('Honda CT125 lawan Yamaha PG1', '', 'Honda CT125', 'Yamaha PG1')).toBeUndefined()
    expect(product('Harga kopi naik', '')).toBeUndefined()
  })

  it('keeps a sad story quiet and free of made-up pictures, whatever the model says', () => {
    const script = parseReelAnswer(answer(), { ...story, title: 'Banjir merendam kebun kopi' }, 'id')
    expect(script.sensitive).toBe(true)
    expect(new Set(script.scenes.map((scene) => scene.transition))).toEqual(new Set(['none', 'fade']))
    expect(script.scenes.map((scene) => scene.picture)).not.toContain('gambar_ai')
    expect(new Set(script.scenes.map((scene) => scene.motion))).toEqual(new Set(['zoomIn']))
  })

  it('draws for a fraud, never for a death, whatever words the story is told in', () => {
    const told = (title: string, sensitif = false) => {
      const { crime, mayDraw, scenes } = parseReelAnswer(JSON.stringify({ ...JSON.parse(answer()), sensitif }), { ...story, title }, 'id')
      return [crime, mayDraw, scenes[4].picture]
    }
    expect(told('Penipuan QRIS palsu di pasar', true)).toEqual([true, true, 'gambar_ai'])
    expect(told('Pedagang ditipu pembeli')).toEqual([true, true, 'gambar_ai'])
    expect(told('Pencuri tewas dikeroyok')).toEqual([true, false, 'commons_foto'])
    expect(told('Harga kopi naik')).toEqual([false, true, 'gambar_ai'])
  })

  it('keeps music from the dead, the hurt and disasters only', () => {
    const grief = (title: string, more: object = {}) => parseReelAnswer(JSON.stringify({ ...JSON.parse(answer()), ...more }), { ...story, title }, 'id').grief
    expect(grief('Cara cegah kebakaran dari power bank', { sensitif: true, duka: false })).toBe(false)
    expect(grief('Penipuan QRIS palsu di pasar', { sensitif: true, duka: false })).toBe(false)
    expect(grief('Kebakaran di Kaligua', { duka: false })).toBe(true)
    expect(grief('Cara polisi menemukan korban tewas', { duka: false })).toBe(true)
    expect(grief('Bus terguling di Ciawi', { sensitif: true, duka: true })).toBe(true)
  })

  it('knows by itself which stories are not for a Reels, and leaves advice to the writer', () => {
    const refused = (title: string, article = '') => isGriefOrCrime({ title, summary: '', article })
    for (const title of ['Gempa guncang Cianjur', 'Kecelakaan beruntun di Tol Cipularang', 'Polisi tangkap pelaku penipuan QRIS', 'Kabar duka dari dunia musik', 'Gunung Semeru erupsi lagi', 'Two killed in a factory fire', 'Dua pria mencuri motor di Depok', 'Polisi sita uang palsu']) expect([title, refused(title)]).toEqual([title, true])
    for (const title of ['Harga kopi naik 12,5 persen', 'Banjir promo akhir tahun di Jakarta', 'Suka duka jualan daring', 'Cara mencegah kebakaran dari power bank', 'Tips hindari penipuan belanja daring', '9 tas yang kembali mencuri perhatian', 'Tanda berlebihan memakai bulu mata palsu']) expect([title, refused(title)]).toEqual([title, false])
    expect(refused('Pabrik di Karawang berhenti', 'Satu orang meninggal setelah mesin roboh.')).toBe(true)
    expect(refused('Pabrik di Karawang berhenti', `${'Produksinya pindah ke Subang. '.repeat(20)}Pendirinya meninggal pada 1990.`)).toBe(false)
  })

  it.each([
    ['Pria di Depok diamankan', { sensitif: true, kejahatan: true }, true],
    ['Warga Demak mengungsi', { sensitif: true, duka: true }, true],
    ['Tips hindari penipuan', { sensitif: false, duka: false, kejahatan: false }, false],
    ['Harga kopi naik', {}, false],
  ])('stops at the first answer that says so: %s', async (title, more, refused) => {
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(JSON.stringify({ ...JSON.parse(answer()), ...more }))
    const made = writeReelScript({ ...story, title: `${title}. ${story.title}` }, null, 'id', 'Ardi', signal)
    if (refused) {
      await expect(made).rejects.toMatchObject({ code: 'story_sensitive' })
      expect(writerCompletion).toHaveBeenCalledTimes(1)
    } else await expect(made).resolves.toMatchObject({ offLimits: false })
  })

  it('says whose number it is, and never "hari ini"', async () => {
    const hotel = { ...story, title: 'Penggemar serbu Jakarta', article: 'Konser digelar di GBK. "Udah naik sih. Kayaknya 30 persen," ujar Nur, penggemar dari Makassar. Tarif rata-rata turun 8 persen.' }
    const script = parseReelAnswer(answer(), story, 'id')
    const told = (say: string, more: object = {}) => ({ ...script, scenes: [script.scenes[0], { ...script.scenes[1], say, voice: say.replace(/\{(.*?)\|.*?\}/g, '$1'), onScreen: 'Naik 30 persen', card: { kind: 'angka' as const, value: '30 persen', label: 'kenaikan harga kamar' }, ...more }, ...script.scenes.slice(2)] })
    const claim = 'Harga kamar naik {30 persen|tiga puluh persen}.'
    expect(reelFaults(told(claim), hotel).join(' ')).toContain('30 persen adalah ucapan')
    expect(reelFaults(told('Tarif rata-rata turun {8 persen|delapan persen}.'), hotel)).toEqual([])
    // With its owner known, code puts the name where it is missing.
    const [, scene] = settleReel(told(claim, { owner: 'Nur' }), hotel, 'id').scenes
    expect(scene).toMatchObject({ voice: 'Menurut Nur, harga kamar naik 30 persen.', onScreen: '', card: { kind: 'angka', label: 'kenaikan harga kamar, menurut Nur' } })
    // Without one the sentence would still pass for a fact: the scene goes.
    expect(settleReel(told(claim), hotel, 'id').scenes).toHaveLength(script.scenes.length - 1)
    expect(parseReelAnswer(JSON.stringify({ ...JSON.parse(answer()), adegan: JSON.parse(answer()).adegan.map((one: object) => ({ ...one, pemilik_angka: 'Berita Uji' })) }), story, 'id').scenes[0].owner).toBeUndefined()

    const dated = told('Konsernya digelar hari ini di GBK.', { card: { kind: 'kalimat' as const, text: 'Konser digelar besok', accent: 'besok' } })
    expect(reelFaults(dated, hotel).join(' ')).toContain('tanpa "hari ini"')
    const settled = settleReel({ ...dated, caption: 'Besok konsernya digelar.' }, hotel, 'id')
    expect(settled.scenes[1]).toMatchObject({ voice: 'Konsernya digelar di GBK.', card: undefined })
    expect(settled.caption).toBe('Konsernya digelar.')
  })

  it('writes the source without a day when the page gives none', () => {
    expect(reelSourceLabel({ ...story, date: '' }, 'id')).toBe('Sumber: Berita Uji')
    const [, { content }] = buildReelMessages({ ...story, date: '' }, null, 'id', 'Ardi')
    expect(content).toContain('tanggal terbit: tidak diketahui')
  })

  it('writes the labels and turns down hype in the language of the reel', () => {
    expect([reelSourceLabel(story, 'mixed'), reelSourceLabel({ ...story, date: '15 December 2026' }, 'en')]).toEqual(['Sumber: Berita Uji · 15 Desember 2026', 'Source: Berita Uji · 15 December 2026'])
    const script = parseReelAnswer(answer(), story, 'en')
    const hyped = { ...script, scenes: script.scenes.map((scene, index) => (index === 1 ? { ...scene, voice: 'You won’t believe the best price', say: 'You won’t believe the best price' } : scene)) }
    const about = (language: 'id' | 'en') => reelIssues(hyped, story, language).join(' ')
    expect(about('en')).toContain("you won't believe")
    expect(about('id')).not.toContain("you won't believe")
  })

  it('ends on something the viewer can use, never on what the news leaves out or on the source', async () => {
    const script = parseReelAnswer(answer(), story, 'id')
    const ending = (say: string, onScreen = '', sensitive = false) => ({ ...script, sensitive, scenes: [...script.scenes.slice(0, -1), { ...script.scenes[5], say, voice: say, onScreen }] })
    const closing = (...given: Parameters<typeof ending>) => closeReel(ending(...given), 'id').scenes[5]
    const about = (say: string) => reelIssues(ending(say), story, 'id').filter((issue) => issue.startsWith('Adegan penutup')).length
    // The end of the QRIS reel of 27 December: nothing to take home, then the source read out without a subtitle.
    expect(about('Beritanya belum menyebut jumlah korban. Sumber: Berita Uji.')).toBe(2)
    expect(closing('Beritanya belum menyebut jumlah korban. Sumber: Berita Uji.', 'Jumlah korban belum disebut', true)).toMatchObject({ voice: 'Tunggu keterangan resmi sebelum membagikan kabar ini.', onScreen: '' })
    expect(closing('Harganya naik. Sumber: Berita Uji.').voice).toBe('Harganya naik.')
    expect(closing('Penyebabnya belum diketahui.').voice).toBe('Ringkasannya ada di caption.')
    // Sad news asks nothing.
    expect(closing('Warga diminta menjauhi sungai. Kamu pernah ke sana?', '', true).voice).toBe('Warga diminta menjauhi sungai.')
    expect(reelIssues(ending('Kamu pernah ke sana?', '', true), story, 'id')).toContain('Adegan penutup berita sensitif bukan pertanyaan. Pakai bentuk E.')
    expect(closing('Cek nama {QRIS|kris} sebelum bayar. Penyebabnya belum diketahui.', 'Cek dulu')).toMatchObject({ say: 'Cek nama {QRIS|kris} sebelum bayar.', voice: 'Cek nama QRIS sebelum bayar.', onScreen: 'Cek dulu' })
    for (const good of ['Kedaimu ikut naik?', 'Promo berlaku sampai toko tutup.', 'Jadi, modal kedai kecil ikut membesar.', 'Catat tanggalnya sebelum pesan.', 'Kalau namanya tidak cocok, jangan bayar.', 'Kalau perangkatmu panas atau berasap, lapor awak kabin.']) {
      expect([about(good), closing(good).voice]).toEqual([0, good])
    }
    expect(closeReel(ending("The report hasn't said when prices drop."), 'en').scenes[5].voice).toBe('The summary is in the caption.')
    // Kept to the end, whatever the model answers three times.
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(answer().replace('Kedaimu ikut naik?', 'Penyebabnya belum disebut.'))
    expect((await writeReelScript(story, null, 'id', 'Ardi', signal)).scenes[5].voice).toBe('Menurut Berita Uji, kedai kecil mulai menaikkan harga.')
  })

  it('opens with words that still hold next week and a title that adds to them', () => {
    const script = parseReelAnswer(answer(), story, 'id')
    const about = (say: string, onScreen: string) => reelIssues({ ...script, scenes: [{ ...script.scenes[0], say, voice: say, onScreen }, ...script.scenes.slice(1)] }, story, 'id').filter((issue) => issue.startsWith('Adegan 1:'))
    expect(about('Harga kopi kini naik lagi.', 'Berita Uji')).toEqual([expect.stringContaining('"kini"')])
    expect(about('Harga kopi naik lagi.', 'Harga kopi naik lagi')).toEqual([expect.stringContaining('sama dengan ucapannya')])
    expect(about('Harga kopi naik lagi.', 'Berita Uji')).toEqual([])
  })

  it('sends back what misleads, and takes it out by itself when the model will not', () => {
    const script = parseReelAnswer(answer(), story, 'id')
    const fares = { ...story, article: 'Tarif ojek turun dari Rp12.100 menjadi Rp11.400 di Jakarta. Penyebabnya belum diketahui.' }
    const told = (say: string) => ({ ...script, scenes: [script.scenes[0], { ...script.scenes[1], say, voice: say }, ...script.scenes.slice(2)] })
    const faults = (say: string, about = fares) => reelFaults(told(say), about)
    expect(faults('Tarifnya turun jadi Rp11.400 di Jakarta.')).toEqual([expect.stringContaining('dari Rp12.100 jadi Rp11.400')])
    expect(faults('Tarifnya turun dari Rp12.100 jadi Rp11.400 di Jakarta.')).toEqual([])
    // What the news leaves out is ours to keep quiet about; what the news itself calls unknown may be said.
    expect(faults('Harganya naik. Beritanya belum menyebut syaratnya.')).toEqual([expect.stringContaining('tidak ada di berita')])
    expect([faults('Penyebabnya belum diketahui.'), faults('Penyebabnya belum diketahui.', story).length]).toEqual([[], 1])
    expect(settleReel(told('Harganya naik. Beritanya belum menyebut syaratnya.'), fares, 'id').scenes[1].voice).toBe('Harganya naik.')
    expect(settleReel(told('Tarifnya turun dari Rp12.100 jadi Rp11.400 di Jakarta.'), fares, 'id').scenes[1]).toMatchObject({
      picture: 'kartu_teks', card: { kind: 'perbandingan', rows: [{ from: 'Rp12.100', to: 'Rp11.400', direction: 'turun' }] },
    })
    const bags = { ...script, scenes: script.scenes.map((scene, index) => ({ ...scene, product: index < 3 ? `Tas ${index}` : undefined })) }
    expect(reelFaults(bags, story)).toEqual([expect.stringContaining('barang bermerek')])
  })

  it('never puts the same title on two scenes, whatever the model answers', async () => {
    const twins = answer().replace('Harga baru', '12,5%').replace('Kedai kecil', '12,5%!')
    expect(reelIssues(parseReelAnswer(twins, story, 'id'), story, 'id')).toEqual([expect.stringContaining('Adegan 5: teks_layar "12,5%" sudah dipakai')])
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(twins)
    const { scenes } = await writeReelScript(story, null, 'id', 'Ardi', signal)
    expect(writerCompletion).toHaveBeenCalledTimes(3)
    expect(scenes.map((scene) => scene.onScreen)).toEqual(['Kopi makin mahal', 'Modal naik', 'Biji kopi', '12,5%!', '', 'Naik di kedai'])
  })

  it('names the product a story is about in its opening title, unless the first two scenes do', () => {
    const script = { ...parseReelAnswer(answer(), story, 'id'), product: 'Huawei MatePad Air Z' }
    const titles = (from: typeof script) => nameProduct(from).scenes.slice(0, 2).map(({ onScreen }) => onScreen)
    const [first, second, ...rest] = script.scenes
    expect(titles(script)).toEqual(['Huawei MatePad Air Z', second.onScreen])
    expect(titles({ ...script, scenes: [first, { ...second, voice: 'MatePad Air Z dari Huawei tiba.' }, ...rest] })).toEqual([first.onScreen, second.onScreen])
    expect(titles({ ...script, product: undefined as unknown as string })).toEqual([first.onScreen, second.onScreen])
  })

  it('uses the best answer when only the style is off, and never reads out another number', async () => {
    const wrong = answer().replaceAll('dua belas koma lima persen', 'dua puluh persen')
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(wrong)
    const script = await writeReelScript(story, null, 'id', 'Ardi', signal)
    expect(writerCompletion).toHaveBeenCalledTimes(3)
    expect(script.scenes[1]).toMatchObject({ voice: shown, say: shown })
  })

  it('sends an invented number back three times, then refuses', async () => {
    vi.mocked(writerCompletion).mockReset().mockResolvedValueOnce(answer('sampai 40 persen')).mockResolvedValueOnce(answer())
    expect((await writeReelScript(story, null, 'id', 'Ardi', signal)).scenes).toHaveLength(6)
    expect(JSON.stringify(vi.mocked(writerCompletion).mock.calls[1][0])).toContain('tidak ada di berita, hapus')

    vi.mocked(writerCompletion).mockReset().mockResolvedValue(answer('sampai 40 persen'))
    await expect(writeReelScript(story, null, 'id', 'Ardi', signal)).rejects.toMatchObject({ code: 'script' })
    expect(writerCompletion).toHaveBeenCalledTimes(4)
  })
})

describe('a script written again around its pictures', () => {
  const about = { story, brand: null, language: 'id' as const, voiceLabel: 'Ardi', signal }
  const long = 'Pemilik kedai kecil sekarang menghitung lagi modal satu cangkir kopi yang dijualnya setiap pagi'
  const script = () => { const read = parseReelAnswer(answer(), story, 'id'); return { ...read, scenes: read.scenes.map((scene, index) => (index % 5 ? { ...scene, voice: long, say: long, onScreen: `Judul ${index}` } : scene)) } }
  const change = (no: number, suara: string) => ({ no, tindakan: 'ganti', suara, teks_layar: 'Karung biji kopi', visual: { jenis: 'commons_foto', kata_kunci: ['coffee sack'] } })
  const says = (...adegan: object[]) => JSON.stringify({ adegan })

  it('changes and leaves out only the empty scenes', async () => {
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(says(change(3, 'Karung biji kopi dari petani kini dibeli kedai kecil dengan harga lebih tinggi.'), { no: 4, tindakan: 'hapus' }, change(2, 'Ini adegan yang gambarnya sudah ada.')))
    const before = script()
    const next = (await reviseReelScript(before, [2, 3], ['karung kopi / Coffee sack'], about))!
    expect(next.from).toEqual([0, 1, null, 4, 5])
    expect(next.script.scenes[2]).toMatchObject({ voice: 'Karung biji kopi dari petani kini dibeli kedai kecil dengan harga lebih tinggi.', queries: ['coffee sack'] })
    expect(next.script.scenes.map(({ voice }) => voice).toSpliced(2, 1)).toEqual([0, 1, 4, 5].map((index) => before.scenes[index].voice))
    expect(writerCompletion).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(vi.mocked(writerCompletion).mock.calls[0][0])).toContain('karung kopi / Coffee sack')
  })

  it('keeps the old scene when the new one brings a number the news does not have, and the ones a reel needs', async () => {
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(says(change(3, 'Harga karungnya naik 45 persen dalam sebulan.'), { no: 1, tindakan: 'hapus' }, { no: 6, tindakan: 'hapus' }))
    expect(await reviseReelScript(script(), [0, 2, 5], [], about)).toBeNull()
    // Sent back once with the reason.
    expect(writerCompletion).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(vi.mocked(writerCompletion).mock.calls[1][0])).toContain('angka ini tidak ada di berita: 45')
  })

  it('sends the same words back once, then keeps the scene as it was', async () => {
    const before = script()
    const same = { ...change(3, before.scenes[2].voice), teks_layar: before.scenes[2].onScreen }
    const other = change(4, 'Karung biji kopi dari petani kini dibeli kedai kecil dengan harga lebih tinggi.')
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(says(same, other))
    expect((await reviseReelScript(before, [2, 3], [], about))!.from).toEqual([0, 1, 2, null, 4, 5])
    expect(JSON.stringify(vi.mocked(writerCompletion).mock.calls[1][0])).toContain('Adegan 3: kalimat dan teks layarnya sama dengan yang lama')
  })

  it('leaves a scene out as it is, but never the opening, the end, the source or more than a reel can miss', () => {
    const before = script()
    const plain = before.scenes.findIndex(({ voice }, index) => index > 0 && index < 5 && !voice.includes(story.source))
    const next = shortenReel(before, [plain], story, 'id')!
    expect(next.from).toEqual([0, 1, 2, 3, 4, 5].filter((index) => index !== plain))
    expect(next.script.scenes.map(({ say }) => say).slice(0, -1)).toEqual(before.scenes.filter((_, index) => index !== plain).map(({ say }) => say).slice(0, -1))
    expect(shortenReel(before, [0], story, 'id')).toBeNull()
    expect(shortenReel(before, [5], story, 'id')).toBeNull()
    expect(shortenReel(before, [2, 3], story, 'id')).toBeNull()
    const named = { ...before, scenes: before.scenes.map((scene, index) => (index === 2 ? { ...scene, voice: `Menurut ${story.source}, ${long}` } : scene)) }
    expect(shortenReel(named, [2], story, 'id')).toBeNull()
  })
})

describe('reel pictures', () => {
  const lines = (count: number, onScreen = '') => Array.from({ length: count }, () => ({ onScreen }))

  it('keeps only what fits the sentence, best first, and never a picture it turned down', () => {
    const answer = {
      gambar: [{ no: 1, isi: 'uap di atas mangkuk', tolak: false }, { no: 2, isi: 'layar berbahasa Spanyol', tolak: true }],
      adegan: [[{ no: 1, cocok: 7, umum: true }, { no: 3, cocok: 9 }, { no: 3, cocok: 8 }], [{ no: 2, cocok: 10 }, { no: 4, cocok: 6 }, { no: 99, cocok: 9 }], 'x', [{ no: 1, cocok: 8 }, null, 5]],
    }
    const picks = parseReelPicks(JSON.stringify(answer), lines(5), 8)
    expect(picks.scenes).toEqual([[{ index: 2, fit: 9, general: false, shows: [] }, { index: 0, fit: 7, general: true, shows: [] }], [], [], [{ index: 0, fit: 8, general: false, shows: [] }], []])
    expect(picks.rejected).toEqual(new Set([1]))
    expect(parseReelPicks('{"adegan": []}', lines(1), 8).scenes).toEqual([[]])
    expect(() => parseReelPicks('tidak tahu', lines(2), 8)).toThrow()
  })

  it('takes a picture of something named only when its caption or its own words say so', () => {
    const titles = ['Rastrelliger kanagurta, ikan kembung', 'Scomberomorus commerson di pasar', 'Ikan segar']
    const picks = (khusus: object, onScreen: string, terbaca = '') => parseReelPicks(JSON.stringify({
      gambar: [{ no: 3, isi: 'ikan', terbaca }], adegan: [{ khusus, gambar: [1, 2, 3].map((no) => ({ no, cocok: 9 })) }],
    }), lines(1, onScreen), 3, undefined, (index) => titles[index]).scenes[0].map(({ index, general }) => [index, general])
    const fish = { nama: ['tenggiri', 'Scomberomorus commerson'], jenis: 'jenis' }
    expect(picks(fish, 'Belah punggungnya')).toEqual([[1, false]])
    expect(picks(fish, 'Belah punggungnya', 'TENGGIRI 90.000/kg')).toEqual([[1, false], [2, false]])
    // Any concert may stand for this one, as an illustration, unless the words on it say it is this one.
    const concert = { nama: ['konser BTS', 'BTS'], jenis: 'acara' }
    expect(picks(concert, 'Hotel ikut penuh')).toEqual([[0, true], [1, true], [2, true]])
    expect(picks(concert, 'Konser BTS di GBK')).toEqual([])
    // Whether the model says so or not: a kembung never stands under the name of another fish.
    expect(picks({}, 'Ikan tenggiri')).toEqual([[1, false]])
    expect(picks({}, 'Ikan kembung')).toEqual([[0, false], [1, false]])
  })

  it('knows which of two things in one sentence each picture shows', () => {
    const answer = { gambar: [], adegan: [{ benda: ['Android', 'iOS'], gambar: [{ no: 1, cocok: 9, benda: ['android'] }, { no: 2, cocok: 8, benda: ['iOS ', 'Android'] }, { no: 3, cocok: 7, umum: true }] }, { benda: ['ponsel'], gambar: [{ no: 1, cocok: 9, benda: ['ponsel'] }] }] }
    const picks = parseReelPicks(JSON.stringify(answer), lines(3), 3)
    expect(picks.things).toEqual([2, 0, 0])
    expect(picks.scenes.map((list) => list.map(({ index, shows }) => [index, shows]))).toEqual([[[0, [0]], [1, [1, 0]], [2, []]], [[0, []]], []])
  })
})

describe('sharpHit', () => {
  const hit = (width: number, height: number, kind: MediaHit['kind'] = 'image') => ({ provider: 'commons', kind, width, height, fileUrl: 'https://upload.wikimedia.org/thumb/a.jpg/1280px-a.jpg' }) as MediaHit

  it('asks for a copy that fills an upright screen, and drops what would come out blurred', () => {
    const copy = (width: number, height: number) => /(\d+)px/.exec(sharpHit(hit(width, height))?.fileUrl ?? '')?.[1]
    expect([copy(6000, 2700), copy(5000, 3400), copy(3000, 2000), copy(3000, 5300), copy(1800, 800)]).toEqual(['3840', '3840', '1920', '1280', undefined])
    expect([sharpHit(hit(854, 480, 'video')), sharpHit(hit(1280, 720, 'video'))?.width]).toEqual([null, 1280])
  })
})

describe('pointAt', () => {
  it('finds back in the picture what is pointed at in the frame', () => {
    expect(pointAt(1080, 1920, { x: 0.2, y: 0.3 }, { x: 0.7, y: 0.35 })).toEqual({ x: 0.7, y: 0.35 })
    // The right edge of the frame is the right edge of the crop, not of the wide picture.
    expect(pointAt(1600, 900, { x: 0.5, y: 0.5 }, { x: 1, y: 0.5 }).x).toBeCloseTo(1053 / 1600)
  })
})

describe('closerPoint', () => {
  /** Grain with a black lower right corner, as a car interior at night. */
  const picture = (bright: number) => {
    const raw = Buffer.from(Array.from({ length: 360 * 640 }, (_, at) => (at % 360 > 90 && at > 360 * 230 ? 8 : at % 7 > 3 ? bright : bright / 4)))
    return sharp(raw, { raw: { width: 360, height: 640, channels: 1 } }).png().toBuffer()
  }
  it('moves in on the subject, and not on its shadow side', async () => {
    const middle = { x: 0.5, y: 0.5 }
    expect(await closerPoint(await picture(250), middle, { x: 0.3, y: 0.2 })).toEqual({ x: 0.3, y: 0.2 })
    expect(await closerPoint(await picture(250), middle, { x: 0.9, y: 0.9 })).toBeUndefined()
  })
})

describe('uprightPart', () => {
  it('follows the focus and stays inside the picture', () => {
    expect(uprightPart(1600, 900, { x: 0.5, y: 0.5 })).toEqual({ left: 547, top: 0, width: 506, height: 900 })
    expect(uprightPart(1600, 900, { x: 1, y: 0 })).toEqual({ left: 1094, top: 0, width: 506, height: 900 })
    expect(uprightPart(900, 2000, { x: 0.5, y: 0 })).toEqual({ left: 0, top: 0, width: 900, height: 1600 })
  })
})

describe('reel document', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const visual = (n: number, kind: 'image' | 'video' = 'image') => ({ assetId: id(n), kind, durationMs: kind === 'video' ? 4000 : 0, whole: false, focus: { x: 0.5, y: 0.4 }, credit: `Foto ${n} / CC BY`, sourceUrl: 'https://commons.test/x' })
  const part = (n: number, durationMs: number, shots: ReelVisual[] = [visual(n * 10)], card: ReelCard | null = null): ReelPart => ({
    scene: { voice: shown, say: line, onScreen: `Adegan ${n}`, motion: 'panUp', transition: 'slideUp' }, voice: { assetId: id(n), durationMs, words: [{ text: 'Harga', startMs: 0, endMs: 300 }, { text: 'naik', startMs: 300, endMs: durationMs }] }, visuals: { card, shots },
  })
  const plain = { voiceName: 'Ardi', ratePct: 0, calm: false, source: '', look: { colors: [], locale: 'id' as const } }
  const parts = [part(1, 3000), part(2, 6000, [visual(20, 'video'), visual(21)]), part(3, 4000, [], { kind: 'angka', value: '12,5%', label: 'Harga biji kopi' })]
  const doc = buildReelDoc(parts, { ...plain, source: 'Sumber: Berita Uji' })

  it('knows how much of it is film', () => {
    const film = [visual(20, 'video')]
    expect(filmShare(buildReelDoc([part(1, 4000, film), part(2, 4000, film)], plain))).toBe(1)
    expect(filmShare(buildReelDoc([part(1, 4000), part(2, 4000)], plain))).toBe(0)
    expect(filmShare(buildReelDoc([part(1, 4000), part(2, 4000, film)], plain))).toBeCloseTo(0.5, 1)
  })

  const card: ReelCard = { kind: 'angka', value: '12,5%', label: 'Harga biji kopi' }
  const film = (n: number) => visual(n, 'video')

  it('plays a film behind a card that the scenes beside it do not show, and none for a sensitive story', () => {
    const parts = [part(1, 3000, [film(10)]), part(2, 3000, [film(20)]), part(3, 3000, [], card), part(4, 3000)]
    const behind = buildReelDoc(parts, plain).clips[2]
    expect(behind.media).toMatchObject({ kind: 'video', assetId: id(10) })
    expect(behind.sourceUrl).toBe('https://commons.test/x')
    expect(filmShare(buildReelDoc([part(1, 3000, [], card), part(2, 3000, [film(20)])], plain))).toBeCloseTo(0.5, 1)
    expect(buildReelDoc(parts, { ...plain, calm: true }).clips[2].media.kind).toBe('color')
    // No film long enough for the scene: the plain ground.
    expect(buildReelDoc([part(1, 9000, [film(10)]), part(2, 9000, [], card)], plain).clips.at(-1)!.media.kind).toBe('color')
  })

  it('stands a wide photo in a frame over film, and credits both', () => {
    const wide = { ...visual(20), whole: true, wide: { aspect: 1.5 } }
    const made = buildReelDoc([part(1, 3000, [film(10)]), part(2, 3000), part(3, 6000, [wide])], plain)
    const shots = made.clips.slice(2)
    expect(shots).toHaveLength(2)
    expect(shots.map((clip) => clip.frame)).toMatchObject([{ plain: true, film: { assetId: id(10), volume: 0 } }, { plain: true, film: { assetId: id(10) } }])
    // It goes on in the second shot where the first left it.
    expect(shots[1].frame!.film!.trimStartMs).toBeGreaterThan(shots[0].frame!.film!.trimStartMs)
    expect(shots[0].credit).toBe('Foto 20 / CC BY\nFoto 10 / CC BY')
    expect(made.texts.map((item) => item.text)).toContain(shots[0].credit)
    expect(docAssetIds(made)).toContain(id(10))
    expect(parseVideoDoc(JSON.parse(JSON.stringify(made)))).toEqual(made)
    expect(filmShare(made)).toBeLessThan(0.3)
  })

  it('sets the source under the credit of the film behind the last card', () => {
    const made = buildReelDoc([part(1, 3000, [film(10)]), part(2, 3000), part(3, 3000, [], card)], { ...plain, source: 'Sumber: Berita Uji' })
    const y = (text: string) => made.texts.findLast((item) => item.text === text)!.transform.y
    expect(y('Sumber: Berita Uji') - y('Foto 10 / CC BY')).toBeGreaterThan(0.025)
  })

  it('starts every scene exactly when its voice does, whatever the transitions take', () => {
    const spans = clipSpans(doc)
    const firstClips = doc.audio.map((item) => spans.find(({ clip }) => clip.id === item.voice?.clipId)!)
    expect(firstClips.map((span) => span.startMs)).toEqual(doc.audio.map((item) => item.startMs))
    expect(doc.audio.map((item) => item.startMs)).toEqual([0, 3250, 9500])
    expect(docDurationMs(doc)).toBe(9500 + 4000 + 900)
    expect(doc.captions.words[2]).toMatchObject({ text: 'Harga', startMs: 3250, endMs: 3550 })
  })

  it('keeps picture and voice together when a scene comes in without a transition', () => {
    const cut = part(2, 3000)
    const made = buildReelDoc([part(1, 3000), { ...cut, scene: { ...cut.scene, transition: 'none' } }, part(3, 3000)], plain)
    const spans = clipSpans(made)
    expect(made.audio.map((item) => spans.find(({ clip }) => clip.id === item.voice?.clipId)!.startMs)).toEqual(made.audio.map((item) => item.startMs))
    expect(docDurationMs(made)).toBe(6500 + 3000 + 900)
  })

  it('breaks no line inside a name in a title', () => {
    expect(wholeNames('Arsenal 1-1 Crystal Palace')).toBe('Arsenal 1-1 Crystal\u00a0Palace')
    expect(wholeNames('Stadion Utama Gelora Bung Karno penuh')).toBe('Stadion Utama Gelora Bung Karno penuh')
  })

  it('fades to a card and from it, so no emptied card is left on the screen', () => {
    const made = buildReelDoc([part(1, 3000), part(2, 3000, [], { kind: 'angka', value: '12,5%', label: 'Harga biji kopi' }), part(3, 3000)], plain)
    expect(made.clips.map((clip) => clip.transition.kind)).toEqual(['none', 'fade', 'fade'])
  })

  it('is a document the editor accepts, with every file, and a card built from layers that can be edited', () => {
    expect(parseVideoDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
    expect(new Set(docAssetIds(doc))).toEqual(new Set([id(1), id(2), id(3), id(10), id(20), id(21)]))
    // The card plays the reel's one film behind it, darkened, and credits its maker.
    expect(doc.clips.at(-1)).toMatchObject({ media: { kind: 'video', assetId: id(20), volume: 0 }, look: { brightness: BACKDROP_BRIGHTNESS }, credit: 'Foto 20 / CC BY' })
    const texts = doc.texts.map((item) => item.text)
    expect(texts).toEqual(expect.arrayContaining(['12,5%', 'Harga biji kopi', 'Sumber: Berita Uji']))
    // The card says it; the scene's title would say it twice.
    expect(texts).not.toContain('Adegan 3')
    expect(doc.audio[0].voice).toMatchObject({ text: shown, say: line })
    expect(doc.clips[0]).toMatchObject({ motion: 'panUp', transition: { kind: 'none' } })
    expect(doc.clips[1].transition.kind).toBe('slideUp')
  })

  it('holds no still picture longer than four seconds, and keeps the news photo whole', () => {
    const { clips } = buildReelDoc([part(1, 8000, [{ ...visual(1), whole: true }]), part(2, 8000, [visual(2, 'video')]), part(3, 3000)], plain)
    expect(clips.map((clip) => [clip.media.kind, clip.fit])).toEqual([['image', 'blur'], ['image', 'blur'], ['image', 'blur'], ['video', 'cover'], ['image', 'cover']])
    const stills = clips.filter((clip) => clip.media.kind === 'image')
    expect(Math.max(...stills.map((clip) => clip.durationMs))).toBeLessThanOrEqual(STILL_MS)
    // Always moving, each shot at another distance, and nothing slides off the side of a whole photo.
    expect(stills.every((clip) => clip.motion !== 'none')).toBe(true)
    expect(new Set(clips.slice(0, 3).map((clip) => clip.zoom)).size).toBe(3)
    expect(clips.slice(1, 3).every((clip) => clip.motion.startsWith('zoom'))).toBe(true)
    expect(buildReelDoc([{ ...part(1, 3000), scene: { ...parts[0].scene, motion: 'none' } }], plain).clips[0].motion).not.toBe('none')
    // The closer shot goes to the point the reviewer named, the first one keeps the frame that was approved.
    expect(buildReelDoc([part(1, 7000, [{ ...visual(1), close: { x: 0.7, y: 0.3 } }])], plain).clips.map((clip) => clip.focus.x)).toEqual([visual(1).focus.x, 0.7])
    // Two pictures for two things take turns, however short the sentence.
    expect(buildReelDoc([part(1, 2750, [visual(1), visual(2)])], plain).clips.map((clip) => clip.durationMs)).toEqual([1825, 1825])
  })

  it('names the source once on the last screen', () => {
    const label = 'Sumber: detikInet · 26 Desember 2026'
    const last = part(1, 4000)
    const end = buildReelDoc([part(2, 3000), { ...last, scene: { ...last.scene, onScreen: 'Sumber: detikInet' } }], { ...plain, source: label })
    expect(end.texts.map((item) => item.text).filter((text) => text.includes('Sumber'))).toEqual([label])
  })

  it('slows a short film down to half speed at most, and brings a sensitive story\'s words in quietly', () => {
    expect([fillSpeed(5000, 4000), fillSpeed(3000, 4000), fillSpeed(1000, 4000)]).toEqual([1, 0.75, null])
    const calm = buildReelDoc(parts, { ...plain, calm: true })
    expect(new Set(calm.texts.filter((item) => item.text.startsWith('Adegan')).map((item) => item.enter))).toEqual(new Set(['fade']))
    // Without a picture left, a dark ground rather than a bright one.
    expect(buildReelDoc([part(1, 3000, [])], { ...plain, calm: true }).clips[0].media).toMatchObject({ kind: 'color', color: '#1c1f2a' })
  })
  it('puts quiet music under the voice for the whole reel, and none without a track', () => {
    const music = buildReelDoc(parts, { ...plain, music: { assetId: id(90), durationMs: 8000 } }).audio.filter((item) => item.role === 'music')
    expect(music.map((item) => [item.startMs, item.durationMs, item.fadeInMs, item.fadeOutMs])).toEqual([[0, 8000, 800, 150], [8000, 6400, 150, 1500]])
    expect(music.every((item) => item.duck && item.volume <= 0.42)).toBe(true)
    expect(doc.audio.some((item) => item.role === 'music')).toBe(false)
  })

  it('has a subtitle for every word the voice says, and takes off the title that says it again', () => {
    const told = (n: number, onScreen: string, voice: string): ReelPart => {
      const words = voice.split(' ').map((text, i) => ({ text, startMs: i * 400, endMs: i * 400 + 400 }))
      return { ...part(n, words.length * 400), scene: { ...parts[0].scene, voice, say: voice, onScreen }, voice: { assetId: id(n), durationMs: words.length * 400, words } }
    }
    const made = buildReelDoc([
      told(1, 'Tekanan darah dan ginjal', 'Tekanan darah dan ginjal bisa rusak pelan tanpa gejala sama sekali'),
      told(2, 'Cek rutin tiap tahun', 'Dokter minta warga cek rutin tiap tahun supaya ketahuan lebih awal'),
      told(3, 'Sepertiga ukuran Pluto', 'Sepertiga ukuran Pluto.'),
    ], plain)
    const pages = captionPages(made.captions.words, made.captions.wordsPerView)
    const uncovered = made.captions.words.filter((word) => {
      for (let at = word.startMs; at < word.endMs; at += 20) if (!pages.some((page) => page.startMs <= at && at < page.endMs)) return true
      return false
    })
    expect(made.captions.words).toHaveLength(25)
    expect(uncovered).toEqual([])
    const titles = made.texts.filter((item) => item.title)
    const doubled = titles.filter((item) => pages.some((page) => page.startMs < item.startMs + item.durationMs && page.endMs > item.startMs && saidByTitle(page, item.text)))
    expect(doubled).toEqual([])
    // Titles come back once the speech has moved on; one with no free stretch is left out.
    expect(titles.map((item) => item.text.replace(/\u00a0/g, ' '))).toEqual(['Tekanan darah dan ginjal', 'Cek rutin tiap tahun'])
  })

  it('hangs titles clear of the credit above them', () => {
    const long = buildReelDoc([part(1, 3000), { ...part(2, 3000), scene: { ...parts[0].scene, onScreen: 'Judul panjang yang butuh beberapa baris di layar' } }], { ...plain, source: 'Sumber: Berita Uji' })
    const box = (text: string) => { const item = long.texts.find((one) => one.text.startsWith(text))!; const half = textHeight(item, '9:16') / 2; return [item.transform.y - half, item.transform.y + half] }
    expect(box('Foto 10')[1]).toBeLessThan(box('Adegan 1')[0])
    expect(box('Foto 20')[1]).toBeLessThan(box('Judul')[0])
    expect(box('Judul')[1]).toBeLessThan(box('Sumber')[0])
  })

  it('allows cards in half of the scenes, never three in a row', () => {
    const crowded = (row: string) => crowdedCards([...row].map((one) => one === 'k'))
    expect([4, 7, 8].map(cardsMax)).toEqual([2, 3, 4])
    expect(crowded('gkkgkg')).toEqual([])
    expect(crowded('gkkkgggg').length).toBeGreaterThan(0)
    expect(crowded('kgkkgk').length).toBeGreaterThan(0)
  })

  describe('in a text style', () => {
    const card: ReelCard = { kind: 'angka', value: '12,5%', label: 'Harga biji kopi' }
    const told = [part(1, 6000), part(2, 3000, [], card), part(3, 4000, [visual(30, 'video')]), ...[4, 5, 6, 7].map((n) => part(n, 3000, [], card))]
    const styled = buildReelDoc(told, { ...plain, source: 'Sumber: Berita Uji', words: SUPER_PRESETS[0].look })

    it('has the spoken words as its only text, with who made what small and faint at the very bottom', () => {
      expect(styled.captions).toMatchObject({ preset: 'tegas', on: true, y: SUPER_PRESETS[0].look.y })
      expect(new Set(styled.texts.map((item) => item.text))).toEqual(new Set(['Sumber: Berita Uji', 'Foto 10 / CC BY', 'Foto 30 / CC BY']))
      for (const item of styled.texts) {
        expect(item.style.size).toBeLessThan(0.03)
        expect(item.transform.opacity).toBeLessThan(0.6)
        expect(item.transform.y).toBeGreaterThan(0.85)
        expect(item.transform.y + textHeight(item, '9:16') / 2).toBeLessThan(0.98)
      }
    })

    it('cuts hard, and never leaves a still picture longer than 2.6 seconds', () => {
      expect(new Set(styled.clips.map((clip) => clip.transition.kind))).toEqual(new Set(['none']))
      for (const clip of styled.clips.filter(({ media }) => media.kind === 'image')) expect(clip.durationMs).toBeLessThanOrEqual(2600)
      expect(docDurationMs(styled)).toBe(docDurationMs(buildReelDoc(told.map((one) => ({ ...one, scene: { ...one.scene, transition: 'none' as const } })), plain)))
    })

    it('marks at most four card scenes, and stays a document that can be saved', () => {
      expect(styled.captions.words.filter((word) => word.card)).toHaveLength(4)
      expect(parseVideoDoc(JSON.parse(JSON.stringify(styled)))).toEqual(styled)
    })
  })
})
