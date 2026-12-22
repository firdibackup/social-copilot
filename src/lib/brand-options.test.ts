import { describe, expect, it } from 'vitest'
import {
  arrangeGroup,
  colorsFromPalettes,
  EMPTY_BRAND,
  labelsForCount,
  normalizeHex,
  normalizeWebsiteUrl,
  parseBrandFields,
  parsePalette,
  pickFirst,
  planReferenceImages,
  REFERENCE_LABELS,
  slideRoles,
  type PoolImage,
} from './brand-options'

describe('parseBrandFields', () => {
  it('trims text, turns CRLF into LF and normalizes the website and colours', () => {
    const parsed = parseBrandFields({
      name: '  Kopi Sinar ',
      facts: '- Buka 08.00\r\n- Bandung',
      websiteUrl: 'kopisinar.id',
      colors: [{ hex: '#ABC', role: 'utama' }],
    })

    expect(parsed).toEqual({
      fields: {
        ...EMPTY_BRAND,
        name: 'Kopi Sinar',
        facts: '- Buka 08.00\n- Bandung',
        websiteUrl: 'https://kopisinar.id/',
        colors: [{ hex: '#aabbcc', role: 'utama' }],
      },
    })
  })

  it('counts code points, so 100 emoji fit in the name and 101 do not', () => {
    expect(parseBrandFields({ name: '☕'.repeat(100) })).toHaveProperty('fields')
    expect(parseBrandFields({ name: '☕'.repeat(101) })).toEqual({ error: 'Nama brand maksimal 100 karakter.' })
  })

  it.each([
    ['a non-object', 'brand'],
    ['a number in a text field', { name: 5 }],
    ['an ftp website', { websiteUrl: 'ftp://kopisinar.id' }],
    ['seven colours', { colors: Array.from({ length: 7 }, () => ({ hex: '#000000', role: 'aksen' })) }],
    ['a colour without a known role', { colors: [{ hex: '#000000', role: 'toString' }] }],
    ['a colour that is not hex', { colors: [{ hex: 'red', role: 'utama' }] }],
  ])('rejects %s', (_label, input) => {
    expect(parseBrandFields(input)).toHaveProperty('error')
  })
})

describe('normalizeHex', () => {
  it('expands short hex and lowercases', () => {
    expect(normalizeHex('#F0a')).toBe('#ff00aa')
    expect(normalizeHex('1A2B3C')).toBe('#1a2b3c')
  })

  it('rejects anything else', () => {
    expect(normalizeHex('#12345')).toBeNull()
    expect(normalizeHex('blue')).toBeNull()
  })
})

describe('parsePalette', () => {
  it('accepts up to five hex colours', () => {
    expect(parsePalette(['#000000', '#ffffff'])).toEqual(['#000000', '#ffffff'])
    expect(parsePalette(Array(6).fill('#000000'))).toBeNull()
    expect(parsePalette(['#FFF'])).toBeNull()
  })
})

describe('normalizeWebsiteUrl', () => {
  it('adds https to a bare domain and keeps an explicit http', () => {
    expect(normalizeWebsiteUrl('kopisinar.id/menu')).toBe('https://kopisinar.id/menu')
    expect(normalizeWebsiteUrl('http://kopisinar.id')).toBe('http://kopisinar.id/')
  })

  it('rejects hosts without a dot and other schemes', () => {
    expect(normalizeWebsiteUrl('localhost:3000')).toBeNull()
    expect(normalizeWebsiteUrl('javascript:alert(1)')).toBeNull()
    expect(normalizeWebsiteUrl('   ')).toBeNull()
  })
})

describe('labelsForCount', () => {
  it.each([
    [1, ['single']],
    [2, ['cover', 'isi']],
    [3, ['cover', 'isi', 'cta']],
    [5, ['cover', 'isi', 'isi', 'isi', 'cta']],
  ])('labels %i images by position', (count, labels) => {
    expect(labelsForCount(count)).toEqual(labels)
  })
})

describe('arrangeGroup', () => {
  it('puts the covers first and the CTAs last, keeping upload order within a role', () => {
    expect(arrangeGroup(['isi', 'cta', 'cover', 'isi'])).toEqual({ order: [2, 0, 3, 1], labels: ['cover', 'isi', 'isi', 'cta'] })
  })

  it('makes unread and general images inner slides and picks a cover when the AI found none', () => {
    expect(arrangeGroup(['cta', null, 'single', 'isi'])).toEqual({ order: [1, 2, 3, 0], labels: ['cover', 'isi', 'isi', 'cta'] })
  })

  it('keeps the upload order, labelled by position, when the AI read nothing', () => {
    expect(arrangeGroup([null, null, null])).toEqual({ order: [0, 1, 2], labels: ['cover', 'isi', 'cta'] })
  })
})

describe('slideRoles', () => {
  it.each([
    [0, []],
    [1, [null]],
    [2, ['cover', 'isi']],
    [5, ['cover', 'isi', 'isi', 'isi', 'cta']],
  ] as const)('gives %i slides the roles %j', (count, roles) => {
    expect(slideRoles(count)).toEqual(roles)
  })
})

describe('planReferenceImages', () => {
  const image = (id: string, label: PoolImage['label'], position = 0): PoolImage => ({ id, label, position })
  const group = [image('cover', 'cover', 0), image('isi-1', 'isi', 1), image('isi-2', 'isi', 2), image('cta', 'cta', 3)]

  it('gives each role an image of its own label, the same inner image to every inner slide', () => {
    expect(planReferenceImages(group, slideRoles(5), pickFirst)).toEqual(['cover', 'isi-1', 'isi-1', 'isi-1', 'cta'])
  })

  it('never lends the cover to an inner or CTA slide that has no image of its own label', () => {
    expect(planReferenceImages([image('cover', 'cover')], slideRoles(3), pickFirst)).toEqual(['cover', null, null])
    expect(planReferenceImages([image('isi', 'isi')], slideRoles(3), pickFirst)).toEqual([null, 'isi', null])
  })

  it('fills every role without an image of its own label with one Umum image', () => {
    const pool = [image('cover', 'cover'), image('umum-1', 'single', 1), image('umum-2', 'single', 2)]

    expect(planReferenceImages(pool, slideRoles(4), pickFirst)).toEqual(['cover', 'umum-1', 'umum-1', 'umum-1'])
    expect(planReferenceImages([image('umum', 'single'), image('isi', 'isi', 1)], slideRoles(3), pickFirst)).toEqual([
      'umum',
      'isi',
      'umum',
    ])
  })

  it('lets a pool of Umum images alone lend its style to every slide', () => {
    expect(planReferenceImages([image('photo', 'single')], slideRoles(4), pickFirst)).toEqual(['photo', 'photo', 'photo', 'photo'])
  })

  it('names the photo label Umum', () => {
    expect(REFERENCE_LABELS.single).toBe('Umum')
  })

  it('gives a one-image post the cover, else a photo', () => {
    expect(planReferenceImages(group, slideRoles(1), pickFirst)).toEqual(['cover'])
    expect(planReferenceImages([image('photo', 'single'), image('isi', 'isi')], [null], pickFirst)).toEqual(['photo'])
  })

  it('picks within each label with the picker it is given, once per role', () => {
    const last = <T,>(items: T[]) => items.at(-1)
    const pool = [...group, image('cover-2', 'cover', 4), image('cta-2', 'cta', 5)]

    expect(planReferenceImages(pool, slideRoles(4), last)).toEqual(['cover-2', 'isi-2', 'isi-2', 'cta-2'])
  })

  it('gives every slide nothing without references', () => {
    expect(planReferenceImages([], slideRoles(3), pickFirst)).toEqual([null, null, null])
  })
})

describe('colorsFromPalettes', () => {
  const roles = (palettes: string[][]) => Object.fromEntries(colorsFromPalettes(palettes).map((color) => [color.role, color.hex]))

  // Real kits of 2026-12-18 to 12-22: ranking alone made white Utama, grey Teks and a brand red Teks.
  it('never makes white or grey the main colour when the covers have a brand colour', () => {
    expect(roles([['#ffffff', '#020202', '#282828', '#c8c8c8', '#c91413']])).toEqual({ utama: '#c91413', latar: '#ffffff', teks: '#020202' })
    expect(roles([['#fafbfb', '#fc1616', '#f5d9d7', '#eb4849', '#f49797']])).toMatchObject({ utama: '#fc1616', latar: '#fafbfb' })
  })

  it('takes the colour the covers share most as the background and a readable one as the text', () => {
    const kit = roles([['#fcfbfa', '#060404'], ['#fefefd', '#262627'], ['#fefefe', '#414a6d']])

    expect(kit.latar).toBe('#fcfbfa')
    expect(kit.teks).toBe('#060404')
    expect(kit.utama).toBe('#414a6d')
  })

  it('falls back to ink or white text when no swatch reads on the background', () => {
    expect(roles([['#fefffe', '#d8d8d8']])).toEqual({ latar: '#fefffe', teks: '#111111' })
    expect(roles([['#0a0a0a', '#151515']])).toEqual({ latar: '#0a0a0a', teks: '#ffffff' })
  })

  it('gives a black and white brand one visible neutral as its main colour', () => {
    expect(roles([['#000000', '#fdfdfd', '#484848', '#c9c9c9', '#848484']])).toEqual({ utama: '#c9c9c9', latar: '#000000', teks: '#fdfdfd' })
  })

  it('ranks a colour the logo shares with the covers first', () => {
    expect(roles([['#ffffff', '#1f6feb', '#111111'], ['#ffffff', '#e11d48', '#111111'], ['#ffffff', '#e11d48']]).utama).toBe('#e11d48')
  })

  // A logo on a coloured square used to give that colour to Latar and leave Utama empty.
  it('keeps a logo that is mostly one colour as the main colour, not the background', () => {
    expect(roles([['#f36b1d', '#fdfdfd', '#040404', '#a7a8a8', '#d8d9d9']])).toMatchObject({ utama: '#f36b1d', latar: '#fdfdfd', teks: '#040404' })
    expect(roles([['#c7252d']])).toEqual({ utama: '#c7252d', latar: '#ffffff', teks: '#111111' })
  })

  it('returns nothing without palettes', () => {
    expect(colorsFromPalettes([])).toEqual([])
  })
})
