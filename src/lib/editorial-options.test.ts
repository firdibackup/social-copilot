import { describe, expect, it } from 'vitest'
import { canRequest, editorialGuide, parseUsername, pickCarousels, pickExamples, readChoice, readExample, REQUEST_COOLDOWN_MS, type EditorialExample } from './editorial-options'

const post = (likes: number | null, slides = 5, comments: number | null = 0) => ({ permalink: `p${likes}`, caption: '', images: Array(slides).fill('https://cdn/x.jpg'), likes, comments })

describe('pickCarousels', () => {
  it('takes the best carousels of three slides or more, with their lift against the typical one', () => {
    const picked = pickCarousels([post(10), post(500, 2), post(40), post(20, 4, 5), post(5)], 2)
    expect(picked.map((item) => item.permalink)).toEqual(['p40', 'p20'])
    // Scores 10, 40, 30 and 5: the typical carousel scores 20.
    expect(picked.map((item) => item.lift)).toEqual([2, 1.5])
  })

  it('keeps the newest without counts', () => {
    expect(pickCarousels([post(null), post(null)], 1)).toEqual([expect.objectContaining({ permalink: 'pnull', lift: null })])
  })
})

describe('reading the AI', () => {
  it('keeps a reading with a hook, two steps and a pattern', () => {
    expect(readExample({ hook: 'Angka + kesalahan', structure: ['Masalah', 'Solusi'], pattern: 'Bayar hook di slide 2' })).toMatchObject({ structure: ['Masalah', 'Solusi'] })
    expect(readExample({ hook: 'x', structure: ['a'], pattern: 'y' })).toBeNull()
    expect(readExample({ educational: false, hook: 'Angka', structure: ['a', 'b'], pattern: 'y' })).toBeNull()
  })

  it('accepts only a username it offered', () => {
    const offered = [{ username: 'kopi.a', followers: 900 }, { username: 'kopi.b', followers: null }]
    const choice = readChoice({ username: '@Kopi.A', reason: 'Audiens sama', candidates: [{ username: 'kopi.a', fit: true, reason: 'cocok' }, { username: 'asing', fit: true }] }, offered)
    expect(choice).toEqual({ username: 'kopi.a', reason: 'Audiens sama', candidates: [{ username: 'kopi.a', followers: 900, fit: true, reason: 'cocok' }] })
    expect(readChoice({ username: 'lain' }, offered).username).toBeNull()
  })

  it('reads a username from a link or a handle', () => {
    expect(parseUsername('https://www.instagram.com/Kopi.Senja/?hl=id')).toBe('kopi.senja')
    expect(parseUsername('@kopi_senja')).toBe('kopi_senja')
    expect(parseUsername('bukan username!')).toBeNull()
  })
})

const example = (angle: string, lift: number | null): EditorialExample => ({
  permalink: null, likes: 10, comments: 2, lift, slides: 5, hook: 'Pertanyaan', structure: ['Masalah', 'Langkah'], angle, benefit: '', cta: 'Simpan', pattern: 'Bayar hook cepat',
})

describe('using the examples', () => {
  it('prefers examples sharing words with the request, then the higher lift', () => {
    const picked = pickExamples([example('tips rumah subsidi', 1), example('promo akhir tahun', 3), example('cicilan rumah pertama', 0.5)], 'Cara memilih rumah pertama', 2)
    expect(picked.map((item) => item.angle)).toEqual(['cicilan rumah pertama', 'tips rumah subsidi'])
  })

  it('tells the writer the patterns only, after the brand and the request', () => {
    const guide = editorialGuide('kopi.a', [example('tips', 1)])
    expect(guide).toContain('@kopi.a')
    expect(guide).toContain('fakta dan suara brand ini, lalu permintaan owner, baru pola ini')
    expect(guide).toContain('Jangan salin kalimatnya')
    expect(guide).toContain('publik: 10 suka, 2 komentar')
    expect(editorialGuide('kopi.a', [])).toBe('')
  })

  it('lets the owner ask again once a day, never while it runs', () => {
    const now = new Date('2026-11-30T10:00:00Z')
    expect(canRequest(null, now)).toBe(true)
    expect(canRequest({ status: 'running', requestedAt: null }, now)).toBe(false)
    expect(canRequest({ status: 'ready', requestedAt: new Date(now.getTime() - 1000) }, now)).toBe(false)
    expect(canRequest({ status: 'none', requestedAt: new Date(now.getTime() - REQUEST_COOLDOWN_MS) }, now)).toBe(true)
  })
})
