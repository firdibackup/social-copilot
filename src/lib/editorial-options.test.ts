import { describe, expect, it } from 'vitest'
import { canRequest, editorialGuide, MAX_EXAMPLES, parseUsername, pickExamples, pickPosts, readChoice, readExample, readExamples, REQUEST_COOLDOWN_MS, type EditorialExample } from './editorial-options'

const written = 'Tiga hal yang sering dilupakan pembeli rumah pertama sebelum akad, dan cara menghindarinya.'
const post = (likes: number | null, caption = written, comments: number | null = 0) => ({ permalink: `p${likes}`, caption, likes, comments })

describe('pickPosts', () => {
  it('takes the best written captions of any post type, with their lift against the typical one', () => {
    const picked = pickPosts([post(10), post(500, 'Promo! #rumah #kpr #promo #diskon #serpong #properti #hunian'), post(40), post(20, written, 5), post(5)], 2)
    expect(picked.map((item) => item.permalink)).toEqual(['p40', 'p20'])
    // Scores 10, 40, 30 and 5: the typical post scores 20. The hashtag-only caption is not read.
    expect(picked.map((item) => item.lift)).toEqual([2, 1.5])
  })

  it('never reads a post that did worse than the typical one', () => {
    const picked = pickPosts([post(10), post(20), post(60), post(null, written, null)])
    expect(picked.map((item) => [item.permalink, item.lift])).toEqual([['p60', 3], ['p20', 1], ['pnull', null]])
  })

  it('keeps the newest without counts', () => {
    expect(pickPosts([post(null), post(null)], 1)).toEqual([expect.objectContaining({ permalink: 'pnull', lift: null })])
  })
})

describe('reading the AI', () => {
  it('keeps a reading with a hook, two steps and a pattern', () => {
    expect(readExample({ hook: 'Angka + kesalahan', structure: ['Masalah', 'Solusi'], pattern: 'Bayar hook di slide 2' })).toMatchObject({ structure: ['Masalah', 'Solusi'] })
    expect(readExample({ hook: 'x', structure: ['a'], pattern: 'y' })).toBeNull()
  })

  it('ties each reading to the caption it names, once, up to the limit', () => {
    const posts = pickPosts([post(30), post(20), post(10)])
    const reading = (number: unknown) => ({ post: number, angle: 'Ide', hook: 'Pertanyaan', structure: ['Masalah', 'Jalan keluar'], pattern: 'Jawab di kalimat kedua' })
    const examples = readExamples({ examples: [reading(2), reading(2), reading(9), reading('1'), { post: 3, hook: 'x' }, reading(1)] }, posts)
    expect(examples.map((example) => [example.permalink, example.likes, example.lift])).toEqual([['p20', 20, 1], ['p30', 30, 1.5]])
    expect(readExamples({ examples: Array.from({ length: 9 }, (_, index) => reading(index + 1)) }, pickPosts(Array.from({ length: 9 }, (_, index) => post(index))))).toHaveLength(MAX_EXAMPLES)
    expect(readExamples(null, posts)).toEqual([])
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
  permalink: null, likes: 10, comments: 2, lift, hook: 'Pertanyaan', structure: ['Masalah', 'Langkah'], angle, benefit: '', cta: 'Simpan', pattern: 'Bayar hook cepat',
})

describe('using the examples', () => {
  it('prefers examples sharing words with the request, then the higher lift', () => {
    const picked = pickExamples([example('tips rumah subsidi', 1), example('promo akhir tahun', 3), example('cicilan rumah pertama', 1.1)], 'Cara memilih rumah pertama', 2)
    expect(picked.map((item) => item.angle)).toEqual(['cicilan rumah pertama', 'tips rumah subsidi'])
  })

  it('leaves out stored examples of posts below the typical one', () => {
    const picked = pickExamples([example('cicilan rumah pertama', 0.9), example('promo', 1.2), example('tanpa angka', null)], 'rumah pertama', 2)
    expect(picked.map((item) => item.angle)).toEqual(['promo', 'tanpa angka'])
    expect(pickExamples([example('sepi', 0.4)], 'sepi')).toEqual([])
  })

  it('tells the writer the patterns only, after the brand and the request', () => {
    const guide = editorialGuide('kopi.a', [example('tips', 1)])
    expect(guide).toContain('@kopi.a')
    expect(guide).toContain('fakta dan suara brand ini, lalu permintaan owner, baru pola ini')
    expect(guide).toContain('Jangan salin kalimatnya')
    expect(guide).toContain('publik: 10 suka, 2 komentar')
    expect(guide).toContain('Ide konten: tips')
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
