import { describe, expect, it } from 'vitest'
import type { BrandColor } from './brand-options'
import {
  buildPolaPrompt,
  checkParts,
  composeParts,
  contrast,
  exactParts,
  fillTemplate,
  fitParts,
  parseParts,
  plainText,
  polaTokens,
  type PolaParts,
} from './pola-gpt'

const parts = (value: Partial<PolaParts>): PolaParts => ({ judul: [], sorotan: '', subjudul: '', isi: '', langkah: [], tombol: '', ...value })

const palette = (colors: Record<string, string>): BrandColor[] =>
  Object.entries(colors).map(([role, hex]) => ({ role, hex }) as BrandColor)

const KOPI = palette({ utama: '#6f4e37', sekunder: '#c8a27a', aksen: '#e07a3f', latar: '#fbf6ee', teks: '#2b1d14' })

describe('composeParts and parseParts', () => {
  it('round-trips every part of a slide', () => {
    const slide = parts({ judul: ['Kopi pahit', 'terus?'], sorotan: 'Coba 3 cara ini', isi: '1. Bukan langkah', langkah: ['Giling kasar', 'Air 92 derajat'], tombol: 'Pesan sekarang', subjudul: 'Rahasianya di suhu' })
    const back = parseParts(composeParts(slide))
    expect(back).toEqual({ ...slide, isi: 'Bukan langkah' })
  })

  it('leaves a headline without a title line alone', () => {
    expect(parseParts('Kopi pahit terus?\nIni sebabnya.')).toBeNull()
    expect(plainText('Kopi pahit terus?')).toBe('Kopi pahit terus?')
  })

  it('gives the slide text without markers', () => {
    expect(plainText('# Kopi pahit\n# terus?\n* Coba ini\n1. Giling\n2. Seduh')).toBe('Kopi pahit\nterus?\nCoba ini\n1. Giling\n2. Seduh')
  })
})

describe('checkParts and fitParts', () => {
  it('accepts a cover within its limits', () => {
    const cover = parts({ judul: ['Kopi rumah', 'selalu pahit?', 'Ini sebabnya'], sorotan: 'Coba 3 cara ini', isi: 'Takaran dan suhu air lebih penting dari biji mahal.' })
    expect(checkParts('cover', cover, 'seimbang')).toEqual([])
  })

  it('names what breaks an inner slide', () => {
    const inner = parts({ judul: ['Suhu air yang tepat'], subjudul: 'Air mendidih membuat kopi gosong', isi: 'Isi', langkah: ['Satu'] })
    const issues = checkParts('isi', inner, 'padat')
    expect(issues).toContain('isi harus kosong untuk kepadatan ini')
    expect(issues).toContain('slide isi wajib 2–3 langkah bernomor (sekarang 1)')
    expect(issues.some((issue) => issue.startsWith('baris judul'))).toBe(true)
  })

  it('wants steps on every inner slide but not on the CTA', () => {
    const inner = parts({ judul: ['Suhu air'], subjudul: 'Air mendidih membuat kopi pahit' })
    expect(checkParts('isi', inner, 'seimbang')).toEqual(['slide isi wajib 2–3 langkah bernomor (sekarang 0)'])
    expect(checkParts('isi', { ...inner, langkah: ['Didihkan air', 'Diamkan satu menit'] }, 'seimbang')).toEqual([])
    expect(checkParts('cta', parts({ judul: ['Mampir yuk'], subjudul: 'Kopi susu gula aren', tombol: 'Pesan sekarang' }), 'seimbang')).toEqual([])
  })

  it('cuts a slide to its limits and drops parts its role lacks', () => {
    const long = parts({
      judul: ['Suhu air', 'yang tepat', 'untuk seduh'],
      sorotan: 'tidak dipakai',
      subjudul: 'Air yang terlalu panas membuat rasa kopi menjadi pahit dan gosong di lidah kita semua',
      isi: 'Satu kalimat isi yang panjang sekali dan melewati batas.',
      langkah: ['a b', 'c d', 'e f', 'g h', 'i j'],
    })
    const fitted = fitParts('isi', long, 'seimbang')
    expect(fitted.sorotan).toBe('')
    expect(fitted.judul).toHaveLength(2)
    expect(fitted.langkah).toHaveLength(3)
    expect(fitted.subjudul.split(' ').length).toBeLessThanOrEqual(12)
    expect(fitted.isi.split(' ').length).toBeLessThanOrEqual(8)
  })
})

describe('polaTokens', () => {
  it('matches the spec script for the Kopi Senja palette', () => {
    expect(polaTokens(KOPI)).toEqual({
      BG: '#FBF6EE', TEXT: '#2B1D14', PRIMARY: '#6F4E37', TINT: '#E7DED4', DECOR: '#D1C4B7', ON_PRIMARY: '#FFFFFF', NEUTRAL: '#CDC6BE', SECOND: '#C8A27A',
    })
  })

  it('darkens a light main colour until it reads on the background', () => {
    const tokens = polaTokens(palette({ utama: '#ff6000', sekunder: '#ffa559', latar: '#ffe6c7', teks: '#454545' }))
    expect(tokens.PRIMARY).toBe('#DA5B0E')
    expect(contrast(tokens.PRIMARY, tokens.BG)).toBeGreaterThanOrEqual(3)
  })

  it('matches the spec script for a dark palette', () => {
    expect(polaTokens(palette({ utama: '#3282b8', sekunder: '#0f4c75', latar: '#1b262c', teks: '#bbe1fa' }))).toMatchObject({
      BG: '#1B262C', TEXT: '#BBE1FA', PRIMARY: '#3282B8', TINT: '#203A4B', DECOR: '#244B64', NEUTRAL: '#536774', SECOND: '#0F4C75',
    })
  })
})

describe('buildPolaPrompt', () => {
  it('leaves out lines whose placeholder is empty', () => {
    expect(fillTemplate('a {X}\nb {Y}\nc', { X: '1', Y: '' })).toBe('a 1\nc')
  })

  it('carries the colours, the text and the swipe button', () => {
    const prompt = buildPolaPrompt(
      { role: 'isi', index: 2, total: 4, parts: parts({ judul: ['Suhu air'], subjudul: 'Jangan pakai air mendidih', langkah: ['Didihkan', 'Diamkan 1 menit'] }), illustration: 'a gooseneck kettle' },
      { colors: KOPI, style: 'natural', logo: false, language: 'id' },
    )
    expect(prompt).toContain('#6F4E37')
    expect(prompt).toContain('Geser ke kanan')
    expect(prompt).toContain('Diamkan 1 menit')
    expect(prompt).toContain('a gooseneck kettle')
    expect(prompt).not.toMatch(/\{[A-Z_]+\}/)
  })
})

describe('a script the owner approved', () => {
  const headline = (value: PolaParts) => [...value.judul, value.sorotan].filter(Boolean).join(' ')

  it('stands on the slide word for word, in smaller type when the title is long', () => {
    const title = 'Air yang baru mendidih bisa membuat kopimu lebih pahit'
    for (const role of ['cover', 'isi', 'cta'] as const) {
      const exact = exactParts(role, { title, body: 'Tunggu 30 detik dulu. Suhu idealnya sekitar 92 derajat.' })
      expect(headline(exact), role).toBe(title)
      expect([exact.subjudul, exact.isi].filter(Boolean).join(' '), role).toBe('Tunggu 30 detik dulu. Suhu idealnya sekitar 92 derajat.')
      // What is stored reads back the same, so a retry draws the same words.
      const read = parseParts(composeParts(exact))!
      expect(headline(read), role).toBe(title)
      const prompt = buildPolaPrompt({ role, index: 2, total: 5, parts: read, illustration: 'a kettle' }, { colors: KOPI, style: 'minimalis', logo: false, language: 'id' })
      for (const row of read.judul) expect(prompt).toContain(row)
      expect(prompt).not.toMatch(/\{[A-Z_]+\}/)
    }
  })

  it('keeps points as points and steps as steps', () => {
    const points = exactParts('isi', { title: 'Alat', body: 'Siapkan ini:\n- Ketel\n- Gilingan' })
    expect([points.subjudul, points.butir, points.langkah]).toEqual(['Siapkan ini:', ['Ketel', 'Gilingan'], []])
    expect(plainText(composeParts(points))).toContain('• Ketel')
    expect(exactParts('isi', { title: 'Cara', body: '1. Giling\n2. Seduh' }).langkah).toEqual(['Giling', 'Seduh'])
  })

  it('leads with the first sentence when there is no title', () => {
    const exact = exactParts('isi', { title: '', body: 'Giling kasar. Hasilnya lebih manis.' })
    expect([headline(exact), exact.subjudul + exact.isi]).toEqual(['Giling kasar.', 'Hasilnya lebih manis.'])
  })
})
