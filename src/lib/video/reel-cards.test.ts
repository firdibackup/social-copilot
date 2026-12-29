import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { contrastRatio } from '../template-brand'
import { CAPTIONS, emptyDoc, newClip } from './defaults'
import type { Media, TextItem, VideoDoc } from './doc'
import { captionBox, textBox, type Box } from './engine/boxes'
import { drawFrame } from './engine/draw'
import type { DrawSources } from './engine/sources'
import { outOfFrame, placeTexts } from './engine/layout'
import { loadDocFonts } from './engine/node/fonts'
import { BACKDROP_BRIGHTNESS, reelCard, type CardLook, type ReelCard } from './reel-cards'
import { DOC_LIMITS, parseVideoDoc } from './validate'

const [W, H] = [1080, 1920]
const fonts = { fontFamily: (name: string) => name }
const nothing: DrawSources = { picture: () => null, ...fonts }
/** The lightest film there can be: a white wall. */
const wall = () => {
  const canvas = createCanvas(W / 4, H / 4)
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W / 4, H / 4)
  return { ...fonts, picture: () => ({ source: canvas as unknown as CanvasImageSource, width: W / 4, height: H / 4 }) }
}
const FILM: Extract<Media, { kind: 'video' }> = { kind: 'video', assetId: '00000000-0000-4000-8000-000000000001', trimStartMs: 0, speed: 1, volume: 0 }
const context = (scale = 1) => createCanvas(W * scale, H * scale).getContext('2d') as unknown as CanvasRenderingContext2D

const CARDS: [string, ReelCard][] = [
  ['angka', { kind: 'angka', value: '8%', label: 'potongan maksimal untuk aplikasi ojol' }],
  ['angka panjang', { kind: 'angka', value: 'Rp225.000–750.000', label: 'bantuan per tahap untuk setiap keluarga penerima manfaat yang terdaftar' }],
  ['perbandingan', { kind: 'perbandingan', rows: [{ label: 'Tarif jarak dekat', from: 'Rp12.100', to: 'Rp11.400', direction: 'turun' }, { label: 'Tarif jarak jauh', from: 'Rp23.000', to: 'Rp26.000', direction: 'naik' }] }],
  ['perbandingan panjang', { kind: 'perbandingan', rows: [{ label: 'Tarif ojek online jarak dekat zona satu', from: 'Rp225.000–750.000', to: 'Rp325.000–950.000', direction: 'naik' }, { label: 'Ongkos kirim', from: 'Rp1.250.000', to: 'Rp980.000', direction: 'turun' }] }],
  ['satu perbandingan', { kind: 'perbandingan', rows: [{ label: 'Bantuan untuk ibu hamil dan anak usia dini', from: 'Rp225.000–750.000', to: 'Rp325.000–950.000', direction: 'naik' }] }],
  ['nama', { kind: 'nama', name: 'Balenciaga Le City', note: 'Tas kulit yang kembali dicari' }],
  ['nama panjang', { kind: 'nama', name: 'Samsung Galaxy S26 Ultra Titanium Edition', note: 'Ponsel lipat pertama dengan layar tanpa bekas lipatan di tengah' }],
  ['daftar', { kind: 'daftar', title: 'Cara cek PKH', items: ['Buka situs Cek Bansos', 'Pilih wilayah tempat tinggal', 'Tulis nama sesuai KTP'] }],
  ['daftar panjang', { kind: 'daftar', title: 'Empat langkah cek bantuan sosial lewat ponsel', items: ['Buka situs Cek Bansos Kemensos lewat peramban di ponselmu ini', 'Pilih provinsi, kabupaten, kecamatan, dan desa sesuai alamat', 'Tulis nama lengkap persis seperti yang tertera di kartu KTP', 'Ketik kode huruf yang muncul lalu tekan tombol Cari Data'] }],
  ['kalimat', { kind: 'kalimat', text: 'Cek dulu namamu sebelum antre ke bank', accent: 'sebelum antre' }],
  ['kalimat panjang', { kind: 'kalimat', text: 'Potongan aplikasi turun menjadi delapan persen, tetapi pendapatan harian pengemudi belum tentu ikut naik', accent: 'belum tentu ikut naik' }],
]
const PALETTES: [string, string[]][] = [
  ['tanpa warna', []], ['kuning', ['#FFD400']], ['putih', ['#ffffff']], ['hitam', ['#000000']], ['abu', ['#808080']], ['merah', ['#E11D2E', '#111111']],
  ['hijau dan kuning', ['#0B6E4F', '#F2B705']], ['oranye', ['#FF6B00']], ['merah muda', ['#ff8fc7', '#7a1fa2']], ['toska', ['#00C2B8']], ['biru murni', ['#0000ff', '#00ff00']], ['krem', ['#F3E3CF']],
  ['bukan warna', ['merah', '#12']],
]
const TURNS = [0, 1, 2, 3]
const DURATION = 6000

const look = (over: Partial<CardLook> = {}): CardLook => ({ colors: [], locale: 'id', calm: false, variant: 0, ...over })
/** The card as the only scene of a reel, with two lines of subtitles all the way. */
function project(card: ReelCard, over: Partial<CardLook> = {}, durationMs = DURATION): VideoDoc {
  const { media, look: dim, texts } = reelCard(card, { startMs: 0, durationMs }, look(over))
  const words = 'tarifnya sekarang berubah untuk'.split(' ').map((text, n) => ({ text, startMs: (n * durationMs) / 4, endMs: ((n + 1) * durationMs) / 4 }))
  return { ...emptyDoc('9:16'), clips: [newClip(media, durationMs, dim ? { look: dim } : {})], texts, captions: { ...CAPTIONS, on: true, words } }
}
const bare = (doc: VideoDoc): VideoDoc => ({ ...doc, captions: { ...doc.captions, on: false } })
const pixels = (doc: VideoDoc, ms: number, sources = nothing, scale = 0.25) => {
  const ctx = context(scale)
  drawFrame(ctx, doc, ms, sources)
  return ctx.getImageData(0, 0, W * scale, H * scale).data
}
const hexAt = (data: Uint8ClampedArray, at: number) => `#${[...data.slice(at, at + 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
const middle = (box: Box) => ({ left: box.cx - box.width / 2, right: box.cx + box.width / 2, top: box.cy - box.height / 2, bottom: box.cy + box.height / 2 })

/** The lowest contrast of any text with what is really painted behind it. */
function lowestContrast(doc: VideoDoc, ms: number, sources = nothing, texts = doc.texts): number {
  const behind = pixels({ ...bare(doc), texts: [] }, ms, sources)
  let lowest = 21
  for (const item of texts) {
    if (item.style.box) { lowest = Math.min(lowest, contrastRatio(item.style.color, item.style.box.color)); continue }
    const box = middle(textBox(context(0.01), item, ms, fonts, W, H))
    for (let y = Math.ceil(box.top / 4); y < box.bottom / 4; y += 3) {
      for (let x = Math.max(0, Math.ceil(box.left / 4)); x < Math.min(W, box.right) / 4; x += 3) {
        lowest = Math.min(lowest, contrastRatio(item.style.color, hexAt(behind, (y * (W / 4) + x) * 4)))
      }
    }
  }
  return lowest
}

beforeAll(async () => { for (const calm of [false, true]) for (const [, card] of CARDS) await loadDocFonts(project(card, { calm })) }, 60_000)

describe.each(CARDS)('kartu %s', (_name, card) => {
  it.each(TURNS)('is an ordinary project, and its texts stand where they were put, in variation %i', (variant) => {
    const doc = project(card, { variant })
    expect(() => parseVideoDoc(JSON.parse(JSON.stringify(doc)))).not.toThrow()
    expect([...placeTexts(context(0.01), doc, fonts)]).toEqual([])
    expect(outOfFrame(context(0.01), doc, fonts)).toEqual([])
  })

  it.each(TURNS)('keeps its texts whole, off the edges, the credit and the subtitles, in variation %i', (variant) => {
    const doc = project(card, { variant })
    const subtitles = middle(captionBox(context(0.01), doc.captions, 100, fonts, W, H)!)
    for (const item of doc.texts) {
      const box = middle(textBox(context(0.01), item, 4000, fonts, W, H))
      expect(box.left, item.text).toBeGreaterThan(W * 0.025)
      expect(box.right, item.text).toBeLessThan(W * 0.98)
      expect(box.top, item.text).toBeGreaterThan(H * 0.17)
      expect(box.bottom, item.text).toBeLessThanOrEqual(subtitles.top + 2)
      // The lines are the card's own: the engine had to break none of them.
      const oneLine = textBox(context(0.01), { ...item, text: item.text.split('\n').fill('x').join('\n') }, 4000, fonts, W, H)
      expect(box.bottom - box.top, item.text).toBeCloseTo(oneLine.height, 0)
    }
  })

  it('says every word once', () => {
    const all = (value: unknown): string[] => typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(all) : []
    const { kind, ...content } = card
    const asked = all(content).filter((text) => !['naik', 'turun'].includes(text) && !(kind === 'kalimat' && text === card.accent))
    const letters = (texts: string[]) => [...texts.join('').replace(/\s/g, '')].sort().join('')
    for (const variant of TURNS) {
      const shown = reelCard(card, { startMs: 0, durationMs: DURATION }, look({ variant })).texts.map((item) => item.text)
      const own = shown.filter((text) => !/^[↑↓\d]$/.test(text)).map((text) => (kind === 'perbandingan' ? text.replace(/^dari /, '') : text))
      expect(letters(own)).toBe(letters(asked))
    }
  })

  it('is not the same picture in the next variation', () => {
    const drawn = TURNS.map((variant) => Buffer.from(pixels(bare(project(card, { variant })), 4000)).toString('base64'))
    expect(new Set(drawn).size).toBe(4)
  })

  it('is a ground and words, with no shape of its own', () => {
    for (const variant of TURNS) expect(Object.keys(reelCard(card, { startMs: 0, durationMs: DURATION }, look({ variant }))).sort()).toEqual(['media', 'texts'])
  })
})

describe('a card over film', () => {
  it.each(CARDS)('%s: plays it darkened, and stays readable over the lightest there is', (_name, card) => {
    for (const variant of TURNS) {
      const doc = project(card, { variant, film: FILM, colors: ['#0000ff'] })
      expect(doc.clips[0]).toMatchObject({ media: FILM, look: { brightness: BACKDROP_BRIGHTNESS } })
      expect(doc.texts.every((item) => item.style.shadow !== !!item.style.box)).toBe(true)
      expect(() => parseVideoDoc(JSON.parse(JSON.stringify(doc)))).not.toThrow()
      // Large brand-coloured letters read at 3; everything white or in a box as small letters must.
      expect(lowestContrast(doc, 4000, wall())).toBeGreaterThanOrEqual(3)
      expect(lowestContrast(doc, 4000, wall(), doc.texts.filter((item) => item.style.color === '#ffffff'))).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('darkens a white wall to a grey white letters stand out on', () => {
    const behind = pixels({ ...bare(project(CARDS[0][1], { film: FILM })), texts: [] }, 4000, wall())
    expect(contrastRatio('#ffffff', hexAt(behind, 0))).toBeGreaterThanOrEqual(5.5)
  })

  it('starts lower when a second line stands under the credit', () => {
    for (const [, card] of CARDS) {
      const { texts } = reelCard(card, { startMs: 0, durationMs: DURATION, labelAbove: true }, look({ film: FILM }))
      for (const item of texts) expect(middle(textBox(context(0.01), item, 4000, fonts, W, H)).top, item.text).toBeGreaterThan(H * 0.2)
    }
  })
})

describe('the colours', () => {
  it.each(PALETTES)('keep every text readable: %s', (_name, colors) => {
    const short = CARDS.filter(([name]) => !name.includes('panjang')).map(([, card]) => card)
    TURNS.forEach((variant) => short.forEach((card, n) => {
      // Every card in the first two, then a turn each: the tones only depend on the variation.
      if (variant > 1 && n % 3 !== variant % 3) return
      expect(lowestContrast(project(card, { colors, variant }), 2600 + n * 500), `${card.kind} ${variant}`).toBeGreaterThanOrEqual(4.5)
    }))
    expect(lowestContrast(project(short[1], { colors, calm: true }), 3000)).toBeGreaterThanOrEqual(4.5)
  }, 30_000)

  it('stay readable from the first second to the last', () => {
    for (const [, card] of CARDS) for (const variant of [0, 1]) for (const ms of [700, 5600]) expect(lowestContrast(project(card, { variant }), ms), `${card.kind} ${variant} ${ms}`).toBeGreaterThanOrEqual(4.5)
  })

  it('are the brand\'s', () => {
    const [plain, bold] = [0, 1].map((variant) => reelCard(CARDS[0][1], { startMs: 0, durationMs: DURATION }, look({ colors: ['#0B6E4F', '#F2B705'], variant })))
    expect(bold.media).toMatchObject({ kind: 'color', color: '#0b6e4f' })
    expect(plain.texts.some((item) => item.style.color === '#f2b705')).toBe(true)
  })
})

describe('a calm card', () => {
  it.each(CARDS)('only fades, has no loud colour and no film behind it: %s', (_name, card) => {
    const { media, look: dim, texts } = reelCard(card, { startMs: 0, durationMs: DURATION }, look({ calm: true, variant: 1, film: FILM, colors: ['#ff0000', '#ffd400'] }))
    // Nothing flies in. What opens the video is there at once, and the card stays until the next scene covers it.
    for (const item of texts) expect([['fade', 'none'], ['none', 'none']]).toContainEqual([item.enter, item.exit])
    expect(dim).toBeUndefined()
    expect(media.kind).toBe('color')
    if (media.kind !== 'color') return
    for (const color of [media.color, media.to!]) {
      const parts = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))
      expect(Math.max(...parts) - Math.min(...parts), color).toBeLessThan(30)
      expect(Math.max(...parts), color).toBeLessThan(110)
    }
  })
})

describe('reelCard', () => {
  it.each([700, 1500, 3000, 9000])('stays inside a scene of %i ms that starts later', (durationMs) => {
    for (const [, card] of CARDS) for (const variant of TURNS) {
      const { texts } = reelCard(card, { startMs: 12_345, durationMs }, look({ variant }))
      for (const item of texts) {
        expect(item.startMs).toBeGreaterThanOrEqual(12_345)
        expect(item.startMs + item.durationMs).toBe(12_345 + durationMs)
        expect(item.durationMs).toBeGreaterThanOrEqual(durationMs / 2)
        const times = item.keyframes.map((frame) => frame.atMs)
        expect(times).toEqual([...times].sort((a, b) => a - b))
      }
    }
  })

  it('uses few enough layers for a reel of twelve scenes, half of them cards', () => {
    for (const [, card] of CARDS) for (const variant of TURNS) {
      const { texts } = reelCard(card, { startMs: 0, durationMs: 3000 }, look({ variant }))
      expect(texts.length).toBeLessThanOrEqual(9)
    }
    // Never two of a kind in a row, so at most every other card is the busiest one.
    expect(6 * 9).toBeLessThanOrEqual(DOC_LIMITS.texts)
  })

  it('speaks the reel\'s language', () => {
    const card: ReelCard = { kind: 'perbandingan', rows: [{ label: 'Short rides', from: 'Rp12,100', to: 'Rp11,400', direction: 'turun' }] }
    const textsOf = (locale: 'id' | 'en') => reelCard(card, { startMs: 0, durationMs: 3000 }, look({ locale })).texts.map((item) => item.text.replace(/\n/g, ' '))
    expect(textsOf('en')).toEqual(['Short rides', 'from Rp12,100', '↓', 'Rp11,400'])
    expect(textsOf('id')[1]).toBe('dari Rp12,100')
  })

  it('never marks half a word', () => {
    const texts = reelCard({ kind: 'kalimat', text: 'Omzet: Rp13 jutaan', accent: 'Rp13 juta' }, { startMs: 0, durationMs: 3000 }, look()).texts.map((item) => item.text)
    expect(texts.map((line) => line.replace(/\n/g, ' '))).toEqual(['Omzet:', 'Rp13 jutaan'])
  })

  it('takes cards with a part missing', () => {
    const cards: ReelCard[] = [
      { kind: 'angka', value: '8%', label: '' }, { kind: 'nama', name: 'Le City', note: '' }, { kind: 'daftar', title: 'Cara', items: [] },
      { kind: 'kalimat', text: 'Cek dulu', accent: '' }, { kind: 'kalimat', text: 'Cek dulu', accent: 'tidak ada' }, { kind: 'kalimat', text: 'Cek dulu', accent: 'cek dulu' },
      { kind: 'nama', name: 'Pneumonoultramicroscopicsilicovolcanoconiosis', note: '' }, { kind: 'perbandingan', rows: [] },
    ]
    for (const card of cards) for (const variant of TURNS) {
      const doc = project(card, { variant })
      expect(() => parseVideoDoc(JSON.parse(JSON.stringify(doc)))).not.toThrow()
      expect(outOfFrame(context(0.01), doc, fonts)).toEqual([])
      expect(doc.texts.every((item) => item.text.trim())).toBe(true)
    }
  })

  it('uses the brand\'s font, and Inter for one it does not know', () => {
    const fontsOf = (font: string) => new Set(reelCard(CARDS[5][1], { startMs: 0, durationMs: 3000 }, look({ font })).texts.map((item) => item.style.font))
    expect(fontsOf('Poppins')).toEqual(new Set(['Poppins', 'Inter']))
    expect(fontsOf('Comic Punya Saya')).toEqual(new Set(['Inter']))
  })
})


describe('a card never stands still', () => {
  const LONG = 8000
  /** When something new comes in or beats, over the card's time. */
  const moments = (texts: TextItem[]) => [0, LONG, ...texts.flatMap((item) => [item.startMs, ...(item.keyframes ?? []).filter((frame) => frame.scale !== undefined).map((frame) => item.startMs + frame.atMs)])]
    .filter((ms) => ms <= LONG).sort((a, b) => a - b)

  it.each(CARDS)('%s: something happens at least every 4 seconds', (_, card) => {
    const at = moments(reelCard(card, { startMs: 0, durationMs: LONG }, look()).texts)
    expect(Math.max(...at.slice(1).map((ms, n) => ms - at[n]))).toBeLessThanOrEqual(4000)
  })

  it.each(CARDS)('%s: no line starts with punctuation', (_, card) => {
    const lines = reelCard(card, { startMs: 0, durationMs: LONG }, look()).texts.flatMap((item) => item.text.split('\n'))
    expect(lines.filter((line) => /^\s*[,.;:!?)]/.test(line))).toEqual([])
  })

  it('brings each item of a list in when the voice says it', () => {
    const words = 'pertama buka situsnya lalu setelah itu pilih wilayah dan terakhir tulis namamu'.split(' ').map((text, n) => ({ text, startMs: 1000 + n * 500, endMs: 1450 + n * 500 }))
    const card: ReelCard = { kind: 'daftar', title: 'Cara cek', items: ['Buka situs', 'Pilih wilayah', 'Tulis nama'] }
    const { texts } = reelCard(card, { startMs: 1000, durationMs: LONG, words }, look())
    const start = (text: string) => texts.find((item) => item.text.includes(text))!.startMs
    expect(start('Pilih wilayah')).toBeGreaterThan(start('Buka situs') + 1000)
    expect(start('Tulis nama')).toBeGreaterThan(start('Pilih wilayah') + 1000)
  })
})
