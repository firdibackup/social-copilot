import { describe, expect, it } from 'vitest'
import { analyzeDoc, imageSrcSet, safeHref, slugDraft, slugify, uniqueSlug } from './blog-render'

const STORAGE = 'https://db.example.id'
const stored = (name: string) => `${STORAGE}/storage/v1/object/public/blog/2026/${name}`
const doc = (...content: object[]) => ({ type: 'doc', content })
const p = (...content: object[]) => ({ type: 'paragraph', content })
const t = (text: string, marks?: object[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) })

describe('analyzeDoc sanitizing', () => {
  it('escapes markup typed as text, so <script> and onerror never become HTML', () => {
    const { html } = analyzeDoc(doc(p(t('<script>alert(1)</script><img src=x onerror=alert(1)>'))))
    expect(html).toBe('<p>&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;</p>')
  })

  it('drops javascript:, data: and protocol-relative links but keeps their text', () => {
    for (const href of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,<b>x</b>', '//evil.example', '/\\evil.example']) {
      const { html, links } = analyzeDoc(doc(p(t('klik', [{ type: 'link', attrs: { href } }]))))
      expect(html).toBe('<p>klik</p>')
      expect(links).toEqual([])
    }
  })

  it('writes internal links bare and external ones with noopener, or sponsored when marked', () => {
    const { html, links } = analyzeDoc(doc(p(
      t('panduan', [{ type: 'link', attrs: { href: '/panduan/jadwal/jadwalkan-posting' } }]),
      t(' sumber', [{ type: 'link', attrs: { href: 'https://help.instagram.com/x' } }]),
      t(' promo', [{ type: 'link', attrs: { href: 'https://toko.example/a', rel: 'sponsored' } }]),
    )))
    expect(html).toContain('<a href="/panduan/jadwal/jadwalkan-posting">panduan</a>')
    expect(html).toContain('<a href="https://help.instagram.com/x" rel="noopener" target="_blank"> sumber</a>')
    expect(html).toContain('rel="sponsored noopener"')
    expect(links.map((link) => link.internal)).toEqual([true, false, false])
  })

  it('ignores unknown nodes and attributes: no iframe, style or event handler can come out', () => {
    const { html } = analyzeDoc(doc(
      { type: 'iframe', attrs: { src: 'https://evil.example' }, content: [t('isi')] },
      { type: 'paragraph', attrs: { style: 'color:red', onclick: 'alert(1)' }, content: [t('a', [{ type: 'span', attrs: { style: 'x' } }])] },
    ))
    expect(html).toBe('isi<p>a</p>')
    expect(html).not.toMatch(/iframe|style|onclick/)
  })

  it('shows images only from the blog bucket or a stock host, with alt, size and lazy loading', () => {
    const image = (src: string) => ({ type: 'blogImage', attrs: { src, alt: 'Cangkir "kopi" <senja>', width: 1600, height: 900, widths: [640, 960, 1280, 1600] } })
    const { html, images } = analyzeDoc(doc(image(stored('kopi-1600.webp')), image('https://evil.example/x.webp'), image('javascript:alert(1)')), { storageOrigin: STORAGE })
    expect(images).toHaveLength(1)
    expect(html).toContain(`src="${stored('kopi-1600.webp')}"`)
    expect(html).toContain('alt="Cangkir &quot;kopi&quot; &lt;senja&gt;"')
    expect(html).toContain('width="1600" height="900" loading="lazy" decoding="async"')
    expect(html).toContain(`${stored('kopi-640.webp')} 640w`)
    expect(html).not.toContain('evil')
  })

  it('captions AI images by default and credits stock photos', () => {
    const { html, images } = analyzeDoc(doc(
      { type: 'blogImage', attrs: { src: stored('a-1600.webp'), alt: 'Ilustrasi meja kopi', kind: 'ai', caption: '' } },
      { type: 'blogImage', attrs: { src: 'https://images.unsplash.com/photo-1?ixid=1', alt: 'Barista menuang susu', kind: 'stock', credit: 'Ana', creditUrl: 'https://unsplash.com/@ana', source: 'Unsplash', sourceUrl: 'https://unsplash.com' } },
    ), { storageOrigin: STORAGE })
    expect(html).toContain('<figcaption>Ilustrasi dibuat dengan AI</figcaption>')
    expect(html).toContain('Foto: <a href="https://unsplash.com/@ana" rel="noopener" target="_blank">Ana</a> / <a href="https://unsplash.com/" rel="noopener" target="_blank">Unsplash</a>')
    expect(images[1].credit?.name).toBe('Ana')
  })

  it('demotes a body H1 to H2, counts it, and gives headings unique anchors', () => {
    const { html, headings, bodyH1 } = analyzeDoc(doc(
      { type: 'heading', attrs: { level: 1 }, content: [t('Judul lagi')] },
      { type: 'heading', attrs: { level: 2 }, content: [t('Cara mulai')] },
      { type: 'heading', attrs: { level: 2 }, content: [t('Cara mulai')] },
    ))
    expect(bodyH1).toBe(1)
    expect(html).not.toContain('<h1')
    expect(headings.map((heading) => heading.id)).toEqual(['judul-lagi', 'cara-mulai', 'cara-mulai-2'])
  })

  it('counts words across blocks', () => {
    expect(analyzeDoc(doc(p(t('satu dua')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('tiga'))] }] })).words).toBe(3)
  })
})

describe('slugs', () => {
  it('makes ASCII slugs of at most 60 characters', () => {
    expect(slugify('Cara Membuat Carousel Instagram: 7 Langkah & Contoh!')).toBe('cara-membuat-carousel-instagram-7-langkah-dan-contoh')
    expect(slugify('Kafé Senja')).toBe('kafe-senja')
    expect(slugify('a'.repeat(70)).length).toBe(60)
  })

  it('numbers a slug that is taken', () => {
    expect(uniqueSlug('ide-konten', [])).toBe('ide-konten')
    expect(uniqueSlug('ide-konten', ['ide-konten', 'ide-konten-2'])).toBe('ide-konten-3')
    expect(uniqueSlug('', [])).toBe('artikel')
  })
})

describe('safeHref and srcset', () => {
  it('accepts site paths, anchors, mailto and http(s) only', () => {
    expect(safeHref('/fitur')).toBe('/fitur')
    expect(safeHref('#cara')).toBe('#cara')
    expect(safeHref('mailto:halo@example.com')).toBe('mailto:halo@example.com')
    expect(safeHref('vbscript:x')).toBeNull()
  })

  it('lists only the stored widths', () => {
    expect(imageSrcSet(stored('a-960.webp'), [640, 960])).toBe(`${stored('a-640.webp')} 640w, ${stored('a-960.webp')} 960w`)
    expect(imageSrcSet(stored('a-640.webp'), [640])).toBeNull()
  })
})

describe('slugDraft', () => {
  it('keeps a hyphen while the slug is typed, letter by letter, and slugify finishes it', () => {
    let value = ''
    for (const key of 'cara-membuat-carousel-') value = slugDraft(value + key)
    expect(value).toBe('cara-membuat-carousel-')
    expect(slugDraft('Cara  Membuat ')).toBe('cara-membuat-')
    expect(slugDraft('-awal')).toBe('awal')
    expect(slugify(value)).toBe('cara-membuat-carousel')
  })
})
