import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AiLimitError } from './ai'
import { loadSlidePhotos, type SlidePhoto } from './assets'
import { loadAttachment } from './attachments'
import { getBrandVisual, loadReferenceImage, VISUAL_BODY_BUDGET, type BrandVisual } from './brand'
import { buildImagePrompt, drawImage, EDIT_PROPORTIONS, imageErrorMessage, imageLog, PhotoAreaMissing } from './image-ai'
import { DESIGN_STYLES, type DesignStyleId } from './design-styles'
import type { ImageInput } from './image-options'
import { NO_COPIED_LOGO } from './logo-options'
import { chatCompletion, generateImage, RouterApiError } from './nine-router'
import { placePhotos } from './photo-area'
import { SlideImageError, toReferenceDataUrl } from './slide-image'
import { loadTemplateImage } from './templates'
import { composeSlots, DEFAULT_SYSTEM } from './template-system'

vi.mock('./assets', () => ({ loadSlidePhotos: vi.fn() }))
vi.mock('./photo-area', async (original) => ({ ...(await original<typeof import('./photo-area')>()), placePhotos: vi.fn() }))
vi.mock('./attachments', () => ({ loadAttachment: vi.fn() }))
vi.mock('./templates', () => ({ loadTemplateImage: vi.fn() }))
vi.mock('./connection', () => ({ getConnectedAccountId: vi.fn(async () => 'ig-1'), getConnection: vi.fn(async () => ({ username: 'kopi.senja' })) }))

vi.mock('./brand', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./brand')>()),
  getBrandVisual: vi.fn(),
  loadReferenceImage: vi.fn(),
}))

vi.mock('./nine-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./nine-router')>()),
  generateImage: vi.fn(),
  chatCompletion: vi.fn(),
}))

vi.mock('./slide-image', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./slide-image')>()),
  toReferenceDataUrl: vi.fn(),
}))

const USER = 'user-1'
const ACCOUNT = 'ig-1'
const REFERENCE_IMAGE_ID = '00000000-0000-4000-8000-000000000001'
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])

/** The slide as it comes back with the owner's photo in its place. */
const PLACED = new Uint8Array([9])
const AREA = { left: 0, top: 0, width: 500, height: 600 }
const ownPhoto = (title: string, photo: string): SlidePhoto => ({ id: 'foto-1', title, tags: [], dataUrl: photo, bytes: new Uint8Array([title.length]), width: 1080, height: 1350 })

const BRAND: BrandVisual = {
  name: 'Salah dulu English',
  category: 'Belajar bahasa Inggris',
  visualStyle: 'Foto realistis, cahaya hangat, headline sans-serif putih tebal.',
  colors: [
    { hex: '#181818', role: 'utama' },
    { hex: '#e8b04b', role: 'aksen' },
  ],
  headingFont: 'Inter',
  bodyFont: '',
  designStyle: '',
}

const INPUT: ImageInput = {
  scene: 'Pria muda di kafe dengan laptop',
  headline: 'Aku cuma bisa bilang “thank you”',
  format: '4:5',
  referenceImageId: null,
  example: null,
  productGroupIds: [],
  includeLogo: false,
  siblingImage: null,
  edit: null,
  attachment: null,
  slide: null,
}

const dataUrl = (fill: string, length: number) => `data:image/jpeg;base64,${fill.repeat(length)}`
const exampleFile = (key: string) => dataUrl(`T${key}`, 10)
const inner = { index: 2, count: 5, role: 'isi' as const }

describe('buildImagePrompt', () => {
  it('quotes the headline and carries the brand style, colours by role and fonts', () => {
    const prompt = buildImagePrompt(INPUT, BRAND, [])
    expect(buildImagePrompt(INPUT, { ...BRAND, designRules: 'Kurangi foto keluarga' }, [])).toMatch(/Owner's design rules .*: Kurangi foto keluarga$/)

    expect(prompt).toContain('4:5 portrait')
    expect(prompt).toContain('Scene: Pria muda di kafe dengan laptop')
    expect(prompt).toContain('render exactly this text and no other words: "Aku cuma bisa bilang “thank you”"')
    expect(prompt).not.toContain('line breaks')
    expect(prompt).toContain('Set it in Inter bold, or a close match.')
    expect(prompt).toContain('Brand: Salah dulu English (Belajar bahasa Inggris).')
    expect(prompt).toContain('Brand colours: primary #181818, accent #e8b04b.')
    expect(prompt).toContain('Brand fonts: headings Inter.')
    expect(prompt).toContain('Visual style: Foto realistis')
  })

  it('lets a long single post follow its own design instead of the band and colour rules', () => {
    const headline = Array.from({ length: 20 }, (_, index) => `${index + 1}. She works from home.`).join('\n')
    const single = buildImagePrompt({ ...INPUT, headline, scene: 'Latar krem muda, dua kolom.', slide: null }, BRAND, [])

    expect(single).toContain('text-led single post')
    expect(single).toContain('Follow the layout, sections, columns, boxes, colours, fonts and emphasis described in the scene')
    expect(single).not.toContain('never overlap')
    expect(single).not.toContain('At most two font weights')

    const carousel = buildImagePrompt({ ...INPUT, headline: headline.slice(0, 300), slide: { index: 2, count: 3, role: 'isi' } }, BRAND, [])
    expect(carousel).not.toContain('text-led single post')
    expect(carousel).toContain('each get their own area and never overlap')
  })

  it('names every colour role and both fonts', () => {
    const brand: BrandVisual = {
      ...BRAND,
      colors: [
        { hex: '#000001', role: 'utama' },
        { hex: '#000002', role: 'sekunder' },
        { hex: '#000003', role: 'aksen' },
        { hex: '#000004', role: 'latar' },
        { hex: '#000005', role: 'teks' },
      ],
      bodyFont: 'Lora',
    }

    const prompt = buildImagePrompt(INPUT, brand, [])

    expect(prompt).toContain(
      'Brand colours: primary #000001, secondary #000002, accent #000003, background #000004, text #000005.',
    )
    expect(prompt).toContain('Brand fonts: headings Inter, body Lora.')
  })

  it('falls back to a clean default style and modern fonts without a brand', () => {
    const prompt = buildImagePrompt({ ...INPUT, format: '1:1' }, null, [])

    expect(prompt).toContain('1:1 square')
    expect(prompt).not.toContain('Brand')
    expect(prompt).toContain('Design style: Minimalis Modern.')
    expect(prompt).toContain('Set it in Plus Jakarta Sans bold, or a close match.')
  })

  it('always forbids squashed fonts, shadows and garish text colours when there is text', () => {
    const prompt = buildImagePrompt(INPUT, BRAND, [])

    expect(prompt).toContain('never condensed, compressed, squashed')
    expect(prompt).toContain('no drop shadows, outlines, strokes, glows')
    expect(prompt).toContain('no rainbow, neon or multi-coloured words')
    expect(buildImagePrompt({ ...INPUT, headline: '' }, BRAND, [])).not.toContain('drop shadows')
  })

  it('keeps the line breaks of a multi-line text', () => {
    const prompt = buildImagePrompt({ ...INPUT, headline: 'Make vs Do\nI make coffee.\nI do my homework.' }, null, [])

    expect(prompt).toContain('"Make vs Do\nI make coffee.\nI do my homework."')
    expect(prompt).toContain('Keep its line breaks; the first line is the headline.')
    expect(prompt).toContain('first line in Plus Jakarta Sans bold and the other lines in Inter regular')
  })

  it('forbids any text and any logo without a headline', () => {
    expect(buildImagePrompt({ ...INPUT, headline: '' }, null, [])).toContain(
      'Text: none. No words, letters, numbers, captions or watermarks, and no logos.',
    )
  })

  it('forbids the logo of a design it follows, also on a slide without the brand logo', () => {
    for (const kind of ['reference', 'example'] as const) {
      expect(buildImagePrompt({ ...INPUT, includeLogo: false }, BRAND, [{ kind }])).toContain(NO_COPIED_LOGO)
    }
    expect(buildImagePrompt({ ...INPUT, includeLogo: false }, BRAND, [{ kind: 'product' }])).not.toContain(NO_COPIED_LOGO)
  })

  it('never asks for a drawn logo: a slide that carries the logo only keeps its place free', () => {
    const brand = { ...BRAND, logoPlacement: { position: 'top-left', size: 'medium' } } as BrandVisual
    const prompt = buildImagePrompt({ ...INPUT, includeLogo: true }, brand, [])
    expect(prompt).toContain('Logo: do not draw any logo, brand mark or watermark. Keep the top left corner calm')
    expect(prompt).toContain('the brand logo is added there afterwards')
    // Without the logo on this slide, or without a logo in the kit, the corner is the model's.
    expect(buildImagePrompt({ ...INPUT, includeLogo: false }, brand, [])).not.toContain('Logo: do not draw')
    expect(buildImagePrompt({ ...INPUT, includeLogo: true }, BRAND, [])).not.toContain('Logo: do not draw')
  })

  it('names the input images in the order they are sent', () => {
    const prompt = buildImagePrompt({ ...INPUT, slide: { index: 2, count: 5, role: 'isi' } }, null, [
      { kind: 'current' },
      { kind: 'sibling' },
      { kind: 'reference', note: 'ambil layout-nya saja' },
    ])

    expect(prompt).toContain('slide 2 of 5 of one carousel')
    expect(prompt).toContain('image1 is the slide as it is now.')
    expect(prompt).toContain('image2 is another inner content slide of this carousel')
    expect(prompt).toContain('image3 is a general style reference')
    expect(prompt).toContain('"ambil layout-nya saja"')
  })

  it('keeps text and imagery apart and everything inside the frame, with or without text', () => {
    for (const headline of ['Judul', '']) {
      const prompt = buildImagePrompt({ ...INPUT, headline }, BRAND, [])

      expect(prompt).toContain('the text and the imagery each get their own area and never overlap')
      // The band mandate forbade a big headline beside an illustration (SPEK-POLA-GPT.md).
      expect(prompt).not.toContain('horizontal bands')
      expect(prompt).toContain('fully inside the frame with clear margins')
    }
  })

  it('keeps every word of the text and lets the text lead an inner slide', () => {
    const cover = buildImagePrompt({ ...INPUT, slide: { ...inner, role: 'cover' } }, null, [])
    const isi = buildImagePrompt({ ...INPUT, slide: inner }, null, [])

    expect(isi).toContain('never abbreviate, shorten, paraphrase or leave out words')
    expect(isi).toContain('make the photo or graphic smaller, never the text')
    expect(isi).toContain('the text is the main element and takes the larger share of the slide')
    expect(cover).toContain('never abbreviate')
    expect(cover).not.toContain('the text is the main element')
    expect(buildImagePrompt({ ...INPUT, headline: '', slide: inner }, null, [])).not.toContain('never abbreviate')
  })

  it('follows an attached image the way the owner asked, over the other images and the layout', () => {
    const prompt = buildImagePrompt({ ...INPUT, slide: inner }, null, [{ kind: 'attachment', note: 'ikuti layout gambar ini' }])

    expect(prompt).toContain('image1 is an image the owner attached, with this instruction for this slide: "ikuti layout gambar ini".')
    expect(prompt).toContain('the instruction wins')
    expect(prompt).toContain('If the instruction doesn’t say how, decide from the image')
  })

  it('says nothing about a carousel or a role for a single image', () => {
    const prompt = buildImagePrompt({ ...INPUT, slide: { index: 1, count: 1, role: null } }, null, [])

    expect(prompt).not.toContain('carousel')
    expect(prompt).not.toContain('cover')
  })
})

describe('design styles in the prompt', () => {
  const minimal: BrandVisual = { ...BRAND, visualStyle: '', designStyle: 'minimalis', headingFont: '', bodyFont: '' }
  const carousel = (role: 'cover' | 'isi' | 'cta', images: Parameters<typeof buildImagePrompt>[2] = []) =>
    buildImagePrompt({ ...INPUT, slide: { index: 2, count: 5, role } }, minimal, images)

  it('gives the cover, the inner slides and the CTA their own layout from the chosen style', () => {
    expect(carousel('cover')).toContain('Cover layout: a small label above a large bold headline')
    expect(carousel('isi')).toContain('Inner slide layout: a small slide number top-left')
    expect(carousel('cta')).toContain('CTA layout: centred, one short bold line')
    expect(carousel('isi')).not.toContain('Cover layout')
    for (const role of ['cover', 'isi', 'cta'] as const) expect(carousel(role)).toContain('Design style: Minimalis Modern.')
  })

  it.each(Object.keys(DESIGN_STYLES) as DesignStyleId[])('draws a post in the style picked for it, %s, over the brand’s own', (id) => {
    const style = DESIGN_STYLES[id]
    const own: BrandVisual = { ...BRAND, designStyle: id === 'bold' ? 'natural' : 'bold', visualStyle: 'Cat air lembut' }
    for (const role of ['cover', 'isi', 'cta'] as const) {
      for (const brand of [own, null]) {
        const prompt = buildImagePrompt({ ...INPUT, style: id, slide: { index: 2, count: 5, role } }, brand, [])
        expect(prompt).toContain(`Design style: ${style.label}.`)
        expect(prompt).toContain(style.look)
        expect(prompt).toContain(style.layouts[role])
        expect(prompt).not.toContain('Cat air lembut')
      }
    }
    expect(buildImagePrompt({ ...INPUT, style: id, slide: { index: 1, count: 5, role: 'cover' } }, own, [])).toContain('Brand colours:')
  })

  it('takes the style’s fonts when the owner picked none', () => {
    expect(carousel('cover')).toContain('Set it in Plus Jakarta Sans bold')
    const bold = buildImagePrompt(INPUT, { ...minimal, designStyle: 'bold' }, [])
    expect(bold).toContain('Set it in Poppins bold')
    expect(buildImagePrompt(INPUT, { ...minimal, designStyle: 'bold', headingFont: 'Montserrat' }, [])).toContain(
      'Set it in Montserrat bold',
    )
  })

  it('lets the owner reference fully replace the admin design style', () => {
    const prompt = carousel('isi', [{ kind: 'reference', label: 'isi' }])

    expect(prompt).toContain('the design the owner chose for this post. Take its look')
    expect(prompt).not.toContain('Copy its layout for this slide')
    expect(prompt).not.toContain('Design style: Minimalis Modern.')
    expect(prompt).not.toContain('Inner slide layout: a small slide number top-left')
    expect(prompt).toContain('Brand colours:')
  })

  it('leaves how a photo meets the text to the reference or example, with no fade of its own', () => {
    expect(carousel('cover', [{ kind: 'reference', label: 'cover' }])).not.toMatch(/fade|blend|gentle gradient/i)
    expect(carousel('cover', [{ kind: 'example' }])).not.toMatch(/fade|blend|gentle gradient/i)
  })

  it('lets a later inner slide follow its sibling rather than the recipe', () => {
    expect(carousel('isi', [{ kind: 'sibling' }])).not.toContain('Inner slide layout')
  })

  it('follows a chosen template\'s layout and look like an owner reference, never its brand, with the brand colours', () => {
    const prompt = carousel('cover', [{ kind: 'example' }])

    expect(prompt).toContain('image1 is the cover slide of the design template chosen for this post: match it.')
    expect(prompt).toContain('whether the text is set over the photo or on a panel')
    expect(prompt).toContain('do not copy its words, logo, brand name, people or products')
    expect(prompt).toContain("The owner's reference decides the design of this slide.")
    expect(prompt).toContain('use the brand colours below instead of the reference palette')
    // The generic layout and typography rules undid templates that set text over a photo.
    for (const generic of ['Cover layout', 'each get their own area', 'set text on a plain area or a solid panel']) {
      expect(prompt).not.toContain(generic)
    }
    const colourless = buildImagePrompt({ ...INPUT, slide: inner }, null, [{ kind: 'example' }])
    expect(colourless).toContain('background treatment, colour palette, typography style')
    expect(colourless).not.toContain('use the brand colours')
  })

  it('calls the template of a one-image post its post', () => {
    expect(buildImagePrompt(INPUT, null, [{ kind: 'example' }])).toContain('image1 is the post of the design template chosen for this post')
  })

  it('takes only the style of an Umum reference on an inner slide, which keeps its own layout', () => {
    const prompt = carousel('isi', [{ kind: 'reference', label: 'single' }])

    expect(prompt).toContain('image1 is a general style reference: take its look (background treatment, typography style')
    expect(prompt).toContain('Inner slide layout, made for this text rather than copied from the design')
    expect(prompt).not.toContain('Design style: Minimalis Modern.')
  })

  // Owner, 2026-12-22: inner slides and the CTA held to the template's composition left empty areas, forced photos
  // into its frames and squeezed the letters. Only the cover copies the layout.
  it.each(['isi', 'cta'] as const)('lays out a %s slide for its own text, with the chosen design\'s look only', (role) => {
    for (const images of [[{ kind: 'example' as const }], [{ kind: 'reference' as const, label: role }]]) {
      const prompt = carousel(role, images)

      expect(prompt).toContain('Take its look (background treatment, typography style')
      expect(prompt).toContain('and its typeface, but not its layout: arrange this slide around its own text and content.')
      expect(prompt).toContain(role === 'isi' ? 'Inner slide layout, made for this text' : 'Closing slide layout, made for this text')
      expect(prompt).toContain('no large empty areas')
      expect(prompt).toContain('Show a picture only where the scene asks for one')
      expect(prompt).toContain('make the photo or graphic smaller, never the text')
      expect(prompt).toContain('wide letters stay wide')
      for (const forced of ['Copy its layout', 'Keep the template\'s composition', 'never change the composition', 'big step or point number', 'Design style:']) {
        expect(prompt).not.toContain(forced)
      }
    }
    const cover = carousel('cover', [{ kind: 'example' }])
    expect(cover).toContain('Keep the template\'s composition for this slide exactly')
    expect(cover).toContain('wide letters stay wide')
  })

  it('asks for detailed screens and unsquashed pictures, never placeholder bars', () => {
    const prompt = carousel('isi')

    expect(prompt).toContain('never grey placeholder bars, blank boxes or empty windows')
    expect(prompt).toContain('never stretch or squash them')
    expect(buildImagePrompt({ ...INPUT, headline: '' }, null, [])).not.toContain('placeholder bars')
    // Only a scene that shows a device gets the screen rule: it pushed phones into every topic.
    expect(buildImagePrompt({ ...INPUT, scene: 'Secangkir kopi di meja kayu' }, null, [])).not.toContain('placeholder bars')
  })

  it('follows the composition of an Umum reference on the cover', () => {
    const prompt = carousel('cover', [{ kind: 'reference', label: 'single' }])

    expect(prompt).toContain('image1 is a design reference: follow its style, composition and mood')
    expect(prompt).not.toContain('Design style: Minimalis Modern.')
    expect(prompt).toContain('Set it the way the reference sets its headline')
    expect(prompt).not.toContain('Cover layout:')
  })

  it('keeps the reference layout and fonts while applying the brand palette', () => {
    const kit = { ...BRAND, headingFont: 'Montserrat', bodyFont: 'Inter', colors: [{ hex: '#68462a', role: 'latar' as const }], visualStyle: 'Foto realistis' }
    const scene = { ...INPUT, headline: 'Judul\nIsi', slide: { index: 1, count: 3, role: 'cover' as const } }
    const chosen = buildImagePrompt(scene, kit, [{ kind: 'reference', label: 'cover' }])

    expect(chosen).toContain('background treatment, typography style with its weight and letter case, and graphic motifs')
    expect(chosen).toContain('Brand colours: background #68462a.')
    expect(chosen).toContain('use the brand colours below instead of the reference palette')
    expect(chosen).toContain("The owner's reference decides the design of this slide.")
    expect(chosen).toContain('Set the first line the way the reference sets its headline')
    // Named in the prompt, these would override the reference and every post would look the same.
    for (const overridden of ['Brand fonts:', 'Montserrat', 'Visual style', 'background treatment, colour palette']) {
      expect(chosen).not.toContain(overridden)
    }
    expect(chosen).toContain('Brand: ')

    // Without a chosen design the kit's fonts apply; a template is a chosen design, so its type wins.
    const plain = buildImagePrompt(scene, kit, [])
    expect(plain).toContain('Brand colours: background #68462a.')
    expect(plain).toContain('Set the first line in Montserrat bold')
    expect(plain).not.toContain("The owner's reference decides the design")
    const template = buildImagePrompt(scene, kit, [{ kind: 'example' }])
    expect(template).toContain('Brand colours: background #68462a.')
    expect(template).toContain('Set the first line the way the reference sets its headline')
    expect(template).not.toContain('Montserrat')
  })

  it.each(['cover', 'isi', 'cta'] as const)('uses brand colours with a %s reference and preserves product identity', (role) => {
    const prompt = buildImagePrompt({ ...INPUT, slide: { index: 2, count: 3, role } }, BRAND, [
      { kind: 'reference', label: role }, { kind: 'product' },
    ])
    expect(prompt).toContain('Brand colours: primary #181818, accent #e8b04b.')
    expect(prompt).toContain('use the brand colours below instead of the reference palette')
    expect(prompt).not.toContain('background treatment, colour palette')
    expect(prompt).toContain('preserve its shape, colour, materials, packaging, label and visible branding exactly')
    expect(prompt).toContain(role === 'cover' ? 'Copy its layout for this slide' : 'but not its layout')
  })

  it('falls back to reference colours when the brand has no palette', () => {
    for (const brand of [null, { ...BRAND, colors: [] }]) {
      const prompt = buildImagePrompt(INPUT, brand, [{ kind: 'reference', label: 'single' }])
      expect(prompt).toContain('background treatment, colour palette, typography style')
      expect(prompt).not.toContain('Brand colours:')
      expect(prompt).not.toContain('instead of the reference palette')
    }
  })

  it('keeps the owner\'s design rules above a chosen reference', () => {
    const prompt = buildImagePrompt(INPUT, { ...BRAND, designRules: 'Jangan pakai warna merah.' }, [{ kind: 'reference', label: 'single' }])
    expect(prompt).toContain("Owner's design rules (always follow, they override the scene and any reference): Jangan pakai warna merah.")
  })

  it('keeps the owner’s own visual style in charge when no style was picked, with plain role layouts', () => {
    const prompt = buildImagePrompt({ ...INPUT, slide: { index: 1, count: 3, role: 'cover' } }, BRAND, [])

    expect(prompt).not.toContain('Design style:')
    expect(prompt).toContain('Visual style: Foto realistis')
    expect(prompt).toContain('Cover layout: the hook as a large headline')
  })

  it('marks the past posts’ style as mood only when a style was picked too', () => {
    const prompt = buildImagePrompt(INPUT, { ...BRAND, designStyle: 'elegan' }, [])

    expect(prompt).toContain('Design style: Elegan Premium.')
    expect(prompt).toContain("Visual style of the owner's past posts (take only its mood and imagery; colours and fonts follow the brand settings)")
  })
})

describe('drawImage', () => {
  beforeEach(() => {
    vi.mocked(getBrandVisual).mockReset().mockResolvedValue(BRAND)
    vi.mocked(loadSlidePhotos).mockReset().mockResolvedValue([])
    vi.mocked(placePhotos).mockReset().mockResolvedValue({ bytes: PLACED, areas: [AREA] })
    vi.mocked(loadReferenceImage).mockReset().mockResolvedValue({ dataUrl: dataUrl('R', 400_000), note: 'layout', label: 'single' })
    vi.mocked(loadAttachment).mockReset()
    vi.mocked(loadTemplateImage)
      .mockReset()
      .mockImplementation(async (key) => (key === 'hilang' ? null : { dataUrl: exampleFile(key), photo: null, marks: [] }))
    vi.mocked(generateImage).mockReset().mockResolvedValue(JPEG.toString('base64'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the decoded bytes, the prompt and what was sent', async () => {
    const drawn = await drawImage(USER, ACCOUNT, INPUT)

    expect(Buffer.from(drawn.bytes)).toEqual(JPEG)
    expect(drawn).toMatchObject({ sent: [], skipped: [] })
    expect(vi.mocked(generateImage).mock.calls[0][0]).toEqual({ prompt: drawn.prompt, size: '1088x1360', images: [], everyChannel: true, group: undefined })
  })

  it('asks for the square size', async () => {
    await drawImage(USER, ACCOUNT, { ...INPUT, format: '1:1' })

    expect(vi.mocked(generateImage).mock.calls[0][0].size).toBe('1024x1024')
  })

  it('never lets the model draw the owner\'s photo: it keeps the place free and the photo itself goes in', async () => {
    const product = dataUrl('P', 200_000)
    const photo = ownPhoto('Kopi Botol', product)
    vi.mocked(loadSlidePhotos).mockResolvedValue([photo])

    const drawn = await drawImage(USER, ACCOUNT, {
      ...INPUT,
      productGroupIds: ['00000000-0000-4000-8000-000000000099'],
      photoIds: ['foto-1'],
      referenceImageId: REFERENCE_IMAGE_ID,
    })

    expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual([product, dataUrl('R', 400_000)])
    expect(drawn.sent).toEqual(['product', 'reference'])
    expect(drawn.prompt).toContain('PHOTO AREA (the most important rule)')
    expect(drawn.prompt).toContain('pure green #00FF00')
    expect(drawn.prompt).toContain('image1, a portrait photo')
    // Told what the scene holds, the model draws it: the scene is left out.
    expect(drawn.prompt).not.toContain(INPUT.scene)
    expect(placePhotos).toHaveBeenCalledExactlyOnceWith(new Uint8Array(JPEG), [photo.bytes], 'green')
    expect(drawn.bytes).toBe(PLACED)
  })

  it('asks once more when no place was left for the photo, then fails instead of sending out a made-up picture', async () => {
    vi.mocked(loadSlidePhotos).mockResolvedValue([ownPhoto('Rumah Villa', dataUrl('P', 100))])
    vi.mocked(placePhotos).mockResolvedValueOnce(null)
    const slide = { ...INPUT, productGroupIds: ['00000000-0000-4000-8000-000000000099'] }
    expect((await drawImage(USER, ACCOUNT, slide)).bytes).toBe(PLACED)
    expect(vi.mocked(generateImage).mock.calls[1][0].prompt).toContain('The last attempt drew a picture itself')

    vi.mocked(placePhotos).mockResolvedValue(null)
    await expect(drawImage(USER, ACCOUNT, slide)).rejects.toThrow(PhotoAreaMissing)
  })

  it('keeps the real photo through an edit, and lets the model change it only when the owner asks for that', async () => {
    vi.mocked(loadSlidePhotos).mockResolvedValue([ownPhoto('Rumah Villa', dataUrl('P', 100))])
    const edit = { image: dataUrl('C', 100), instruction: 'perbesar judul', change: '' }
    const slide = { ...INPUT, productGroupIds: ['00000000-0000-4000-8000-000000000099'] }
    const kept = await drawImage(USER, ACCOUNT, { ...slide, edit })
    expect(kept.prompt).toContain('exactly where image1 shows this photo')
    expect(kept.prompt).toContain('keeps its full width')
    expect(kept.prompt).not.toContain('times as wide as it is high')
    // The pill's words are the design's, not the headline's: without this an edit emptied it.
    expect(kept.prompt).toContain('A swipe cue (such as "Geser ke kanan" in its pill)')
    expect(vi.mocked(generateImage).mock.calls[0][0]).toMatchObject({ first: 'chatgpt' })
    expect(kept.bytes).toBe(PLACED)

    vi.mocked(placePhotos).mockClear()
    const changed = await drawImage(USER, ACCOUNT, { ...slide, edit: { ...edit, instruction: 'ubah jadi malam hari', changesPhoto: true } })
    expect(changed.prompt).not.toContain('PHOTO AREA')
    expect(changed.prompt).toContain('preserve its shape, colour, materials')
    expect(placePhotos).not.toHaveBeenCalled()
  })

  it('sends a slide edit with the owner\'s words, without the design it was made from or the logo', async () => {
    const image = dataUrl('C', 100_000)
    const edit = { image, instruction: 'teksnya diperbesar', change: 'Set the headline half again as large.' }

    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, edit, referenceImageId: REFERENCE_IMAGE_ID, includeLogo: true })

    expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual([image])
    expect(drawn.sent).toEqual(['current'])
    expect(drawn.skipped).toEqual([])
    expect(drawn.prompt).toContain('The owner asked for this change: "teksnya diperbesar". It wins over everything else here.')
    expect(drawn.prompt).toContain('Set the headline half again as large.')
    expect(drawn.prompt).not.toContain('at the sizes the design uses')
    expect(drawn.prompt).not.toContain('at the same places and proportions')
    expect(drawn.prompt).not.toContain('brand logo:')
  })

  it('enlarges text in an edit only when asked and never narrows the letters', async () => {
    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, edit: { image: dataUrl('C', 100), instruction: 'gerbangnya tampilkan penuh', change: '' } })

    expect(drawn.prompt).toContain('Only when the request asks for larger text or a smaller picture:')
    expect(drawn.prompt).toContain('Otherwise text and pictures keep their size in image1.')
    expect(drawn.prompt).not.toMatch(/never a subtle tweak\. Larger text/)
    expect(drawn.prompt).toContain(EDIT_PROPORTIONS)
  })

  it('keeps the words of an edited slide whose text is not stored', async () => {
    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, headline: '', edit: { image: dataUrl('C', 100), instruction: 'fotonya dikecilkan', change: '' } })

    expect(drawn.prompt).toContain('Text: keep every word of image1 exactly as it is')
    expect(drawn.prompt).not.toContain('Text: none')
  })

  it('lets an inner slide follow its reference, not the first inner slide made', async () => {
    vi.mocked(loadReferenceImage).mockResolvedValue({ dataUrl: dataUrl('R', 100_000), note: '', label: 'isi' })

    const drawn = await drawImage(USER, ACCOUNT, {
      ...INPUT,
      siblingImage: dataUrl('S', 100_000),
      referenceImageId: REFERENCE_IMAGE_ID,
      slide: { index: 3, count: 5, role: 'isi' },
    })

    expect(drawn.sent).toEqual(['reference'])
    expect(drawn.skipped).toEqual([])
    expect(drawn.prompt).toContain('image1 is an inner content slide')
  })

  it('lets an inner slide follow its style example, not the first inner slide made', async () => {
    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, siblingImage: dataUrl('S', 100), example: 'langkah-bernomor', slide: inner })

    expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual([exampleFile('langkah-bernomor')])
    expect(loadTemplateImage).toHaveBeenCalledWith('langkah-bernomor')
    expect(drawn.sent).toEqual(['example'])
  })

  it('keeps a slide photo-free when its template has no photo, unless the owner sends a photo', async () => {
    vi.mocked(loadTemplateImage).mockResolvedValue({ dataUrl: exampleFile('bold'), photo: false, marks: [] })

    const plain = await drawImage(USER, ACCOUNT, { ...INPUT, example: 'bold', slide: inner })
    const withProduct = await drawImage(USER, ACCOUNT, { ...INPUT, example: 'bold', slide: inner, attachment: { dataUrl: dataUrl('A', 10), note: 'Tampilkan produk ini' } })

    expect(plain.prompt).toContain('No photographs: the chosen template uses no photo')
    expect(withProduct.prompt).not.toContain('No photographs')
  })

  it('holds the cover to its template\'s composition, and lets an inner slide lay out its own text', async () => {
    vi.mocked(loadTemplateImage).mockResolvedValue({ dataUrl: exampleFile('bold'), photo: false, marks: [] })

    const cover = (await drawImage(USER, ACCOUNT, { ...INPUT, example: 'bold', slide: { index: 1, count: 5, role: 'cover' } })).prompt
    const prompt = (await drawImage(USER, ACCOUNT, { ...INPUT, example: 'bold', slide: { index: 3, count: 5, role: 'isi' } })).prompt

    expect(cover).toContain('Keep the template\'s composition for this slide exactly')
    expect(cover).toContain('never change the composition to make room')
    expect(prompt).not.toContain('Keep the template\'s composition')
    expect(prompt).toContain('Do not repeat the cover’s hook layout')
    expect(prompt).toContain('make the photo or graphic smaller, never the text')
    expect(prompt).toContain('No photographs: the chosen template uses no photo')
    expect(prompt).toContain('at least 7% of the slide\'s width away from each edge')
  })

  it('lets the model judge photos from an owner reference it cannot read, never over the owner\'s own photo', async () => {
    const reference = await drawImage(USER, ACCOUNT, { ...INPUT, referenceImageId: REFERENCE_IMAGE_ID, slide: inner })
    const read = await drawImage(USER, ACCOUNT, { ...INPUT, example: 'foto', slide: inner })

    expect(reference.prompt).toContain('Photos follow the chosen design: if it uses no photograph')
    expect(read.prompt).toContain('Photos follow the chosen design')
    vi.mocked(loadTemplateImage).mockResolvedValue({ dataUrl: exampleFile('foto'), photo: true, marks: [] })
    expect((await drawImage(USER, ACCOUNT, { ...INPUT, example: 'foto', slide: inner })).prompt).not.toContain('Photos follow')
  })

  it('stamps the template\'s small details instead of letting the model draw them, never where the logo goes', async () => {
    vi.mocked(loadTemplateImage).mockResolvedValue({
      dataUrl: exampleFile('nomor'), photo: true,
      marks: [{ kind: 'number', at: 'top-right', format: 'fraction' }, { kind: 'handle', at: 'bottom-left' }, { kind: 'arrow', at: 'bottom-right' }],
    })

    vi.mocked(getBrandVisual).mockResolvedValue({ ...BRAND, logoPlacement: { position: 'bottom-right', size: 'medium' } })

    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, example: 'nomor', slide: inner, includeLogo: true })

    // The brand's logo sits bottom right, so the arrow there is left out.
    expect(drawn.marks).toEqual({ marks: [{ kind: 'number', at: 'top-right', format: 'fraction' }, { kind: 'handle', at: 'bottom-left' }], slide: { index: 2, count: 5 }, handle: 'kopi.senja' })
    expect(drawn.prompt).toContain('do not draw any account handle, slide number')
    expect(drawn.prompt).toContain('the slide number in the top right corner, the account handle in the bottom left corner')
    expect(drawn.prompt).not.toContain('No photographs')
  })

  it('lets an inner slide without a reference or example follow the first inner slide made', async () => {
    const siblingImage = dataUrl('S', 100)

    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, siblingImage, slide: inner })

    expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual([siblingImage])
    expect(drawn.sent).toEqual(['sibling'])
  })

  describe('pola slides', () => {
    const POLA = '# Air mendidih\n# bikin pahit\n## Suhu ideal 90-96 derajat\n1. Didihkan air\n2. Diamkan 1 menit'

    it('draws a carousel slide with parts in the fixed layout, matching the finished cover', async () => {
      const cover = dataUrl('S', 100)

      const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, headline: POLA, scene: 'a gooseneck kettle', siblingImage: cover, slide: inner, palette: 'biruKlasik' })

      expect(drawn.pola).toBe(true)
      expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual([cover])
      expect(drawn.prompt).toContain('image1 is the reference slide: slide 1 of this carousel, already finished. Match the reference slide')
      expect(drawn.prompt).toContain('"Air mendidih\nbikin pahit"')
      expect(drawn.prompt).toContain('  2. Diamkan 1 menit')
      expect(drawn.prompt).toContain('Geser ke kanan')
      expect(drawn.prompt).toContain('#3F72AF')
      expect(drawn.prompt).toContain('a gooseneck kettle')
      // None of the old prompt's layout rules.
      expect(drawn.prompt).not.toContain('Design style:')
      expect(drawn.prompt).not.toContain('Scene:')
      expect(drawn.prompt).not.toContain('# Air')
    })

    it('puts the owner\'s product photo in the illustration\'s place', async () => {
      const product = dataUrl('P', 100)
      vi.mocked(loadSlidePhotos).mockResolvedValue([ownPhoto('Es Kopi Gula Aren', product)])

      const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, headline: POLA, slide: inner, productGroupIds: ['00000000-0000-4000-8000-000000000099'], language: 'en' })

      expect(drawn.prompt).toContain('PHOTO AREA (the most important rule)')
      // A box of its own, with the text beside it, and nothing about the 3D object it replaces.
      expect(drawn.prompt).toContain('the photo fills exactly x 530-996, y 170-650')
      expect(drawn.prompt).toContain('inside x 84-490 and above y = 650')
      expect(drawn.prompt).not.toMatch(/3D illustration|illustration column|\{[A-Z_]+\}/)
      expect(drawn.bytes).toBe(PLACED)
      expect(drawn.prompt).toContain('Swipe right')
    })

    it('keeps the old prompt for a slide with a chosen design or a headline without parts', async () => {
      expect((await drawImage(USER, ACCOUNT, { ...INPUT, headline: POLA, example: 'bold', slide: inner })).pola).toBe(false)
      expect((await drawImage(USER, ACCOUNT, { ...INPUT, slide: inner })).pola).toBe(false)
      expect((await drawImage(USER, ACCOUNT, { ...INPUT, headline: POLA, slide: null })).pola).toBe(false)
    })

    it('edits a pola slide with its text and no markers, keeping the logo in the top-left corner', async () => {
      vi.mocked(getBrandVisual).mockResolvedValue({ ...BRAND, logoPlacement: { position: 'bottom-right', size: 'medium' } })

      const drawn = await drawImage(USER, ACCOUNT, {
        ...INPUT, headline: POLA, slide: inner, includeLogo: true, edit: { image: dataUrl('C', 100), instruction: 'perbesar judul', change: '' },
      })

      expect(drawn.pola).toBe(true)
      expect(drawn.prompt).toContain('"Air mendidih\nbikin pahit\nSuhu ideal 90-96 derajat\n1. Didihkan air\n2. Diamkan 1 menit"')
      expect(drawn.prompt).toContain('Top-left corner: leave it as empty plain background')
      expect(drawn.prompt).not.toContain('bottom right corner')
    })
  })

  it('sends an attached image right after the current slide, before products', async () => {
    const image = dataUrl('C', 100)
    const attached = dataUrl('A', 100)
    const product = dataUrl('P', 100)
    vi.mocked(loadSlidePhotos).mockResolvedValue([ownPhoto('Kopi Botol', product)])

    const drawn = await drawImage(USER, ACCOUNT, {
      ...INPUT,
      edit: { image, instruction: 'pakai foto ini', change: '' },
      attachment: { dataUrl: attached, note: 'pakai foto ini' },
      productGroupIds: ['00000000-0000-4000-8000-000000000099'],
      example: 'bento-produk',
    })

    expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual([image, attached, product])
    expect(drawn.sent).toEqual(['current', 'attachment', 'product'])
    expect(drawn.prompt).toContain('image2 is an image the owner attached, with this instruction for this slide: "pakai foto ini".')
  })

  it('loads a stored attachment by its path', async () => {
    const stored = dataUrl('A', 100)
    vi.mocked(loadAttachment).mockResolvedValue(stored)
    const path = `${USER}/lampiran/00000000-0000-4000-8000-000000000005.jpg`

    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, attachment: { path, note: 'Follow its layout.' } })

    expect(loadAttachment).toHaveBeenCalledWith(USER, path, { small: true })
    expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual([stored])
    expect(drawn.sent).toEqual(['attachment'])
  })

  it('reports a stored attachment and a style example that are gone', async () => {
    vi.mocked(loadAttachment).mockResolvedValue(null)

    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, attachment: { path: 'x', note: '' }, example: 'hilang' })

    expect(drawn.sent).toEqual([])
    expect(drawn.skipped).toEqual(['lampiran (tidak ditemukan)', 'template desain (tidak ditemukan)'])
  })

  it('fills the budget exactly, and numbers the next images from image1 after one too big to send', async () => {
    const tooBig = 'x'.repeat(VISUAL_BODY_BUDGET + 1)
    const sibling = 'y'.repeat(VISUAL_BODY_BUDGET)

    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, attachment: { dataUrl: tooBig, note: '' }, siblingImage: sibling })

    expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual([sibling])
    expect(drawn.skipped).toEqual(['lampiran (terlalu besar untuk batas 1 MB 9Router)'])
    expect(drawn.prompt).toContain('image1 is another inner content slide')
  })

  it('reports a reference that is gone', async () => {
    vi.mocked(loadReferenceImage).mockResolvedValue(null)

    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, referenceImageId: REFERENCE_IMAGE_ID, includeLogo: true })

    expect(loadReferenceImage).toHaveBeenCalledWith(USER, REFERENCE_IMAGE_ID)
    expect(drawn.skipped).toEqual(['referensi (tidak ditemukan)'])
    expect(drawn.sent).toEqual([])
  })

  it("uses the given account's brand and products, not the connected one", async () => {
    const productGroupId = '00000000-0000-4000-8000-000000000099'

    await drawImage(USER, 'ig-queued', { ...INPUT, productGroupIds: [productGroupId], includeLogo: true })

    expect(getBrandVisual).toHaveBeenCalledWith(USER, 'ig-queued')
    expect(loadSlidePhotos).toHaveBeenCalledWith(USER, 'ig-queued', expect.objectContaining({ groupIds: [productGroupId] }))
  })

  it('keeps one place per photo on a slide with several', async () => {
    const photos = [ownPhoto('Rumah Grand', dataUrl('G', 100)), ownPhoto('Rumah Hiro', dataUrl('H', 100))]
    vi.mocked(loadSlidePhotos).mockResolvedValue(photos)
    vi.mocked(placePhotos).mockResolvedValueOnce({ bytes: new Uint8Array([1]), areas: [AREA] }).mockResolvedValueOnce({ bytes: PLACED, areas: [AREA, AREA] })
    const ids = ['00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000092']

    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, productGroupIds: ids })

    expect(vi.mocked(loadSlidePhotos).mock.calls[0][2].groupIds).toEqual(ids)
    expect(vi.mocked(generateImage).mock.calls[0][0].images).toEqual(photos.map((photo) => photo.dataUrl))
    expect(drawn.prompt).toContain('Exactly 2 such areas, apart from each other, in reading order')
    expect(vi.mocked(placePhotos).mock.calls[0][1]).toEqual(photos.map((photo) => photo.bytes))
    // The first image had room for one of the two.
    expect(vi.mocked(generateImage).mock.calls[1][0].prompt).toContain('left too few places')
    expect(drawn.bytes).toBe(PLACED)
  })

  it('draws an old post without an account without any brand', async () => {
    const drawn = await drawImage(USER, null, { ...INPUT, productGroupIds: ['00000000-0000-4000-8000-000000000099'], includeLogo: true })

    expect(getBrandVisual).not.toHaveBeenCalled()
    expect(loadSlidePhotos).not.toHaveBeenCalled()
    expect(drawn.sent).toEqual([])
  })

  it('loads only the images the input asks for', async () => {
    await drawImage(USER, ACCOUNT, INPUT)

    expect(loadReferenceImage).not.toHaveBeenCalled()
  })

  it('still draws without the brand when the kit cannot be read', async () => {
    vi.mocked(getBrandVisual).mockRejectedValue(new Error('relation "brand_kit" does not exist'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const drawn = await drawImage(USER, ACCOUNT, INPUT)

    expect(drawn.prompt).not.toContain('Brand colours')
    expect(console.error).toHaveBeenCalled()
  })

  it('passes a provider error on', async () => {
    const rejected = new RouterApiError('Codex did not return an image.', 200)
    vi.mocked(generateImage).mockRejectedValue(rejected)

    await expect(drawImage(USER, ACCOUNT, INPUT)).rejects.toBe(rejected)
  })
})

describe('imageLog', () => {
  it('keeps the byte count, the prompt and what was sent, never image data', () => {
    const drawn = { bytes: new Uint8Array(1234), prompt: 'Kafe', sent: ['sibling' as const], skipped: ['logo (tidak ditemukan)'], marks: { marks: [], slide: null, handle: null }, pola: false, kept: [] }

    expect(imageLog(drawn)).toEqual({ bytes: 1234, prompt: 'Kafe', sent: ['sibling'], skipped: ['logo (tidak ditemukan)'], marks: [] })
  })
})

describe('drawImage for a template slide', () => {
  const headline = composeSlots(DEFAULT_SYSTEM, [{ key: 'judul', text: 'Cek ongkir dulu' }, { key: 'isi', text: 'Ongkir mahal bikin pembeli mundur.' }])
  const design = {
    templates: [
      { role: 'cover' as const, dataUrl: dataUrl('C', 100) },
      { role: 'isi' as const, dataUrl: dataUrl('I', 100) },
      { role: 'cta' as const, dataUrl: dataUrl('A', 100) },
    ],
    pack: true,
    marks: [],
    cover: dataUrl('S', 100),
    previous: dataUrl('V', 100),
  }

  beforeEach(() => {
    vi.mocked(getBrandVisual).mockReset().mockResolvedValue({ ...BRAND, colors: [] })
    vi.mocked(generateImage).mockReset().mockResolvedValue(JPEG.toString('base64'))
    vi.mocked(toReferenceDataUrl).mockReset().mockResolvedValue('data:image/jpeg;base64,AAAA')
    vi.mocked(chatCompletion).mockReset().mockResolvedValue('{"lines":["Cek ongkir dulu","Ongkir mahal bikin pembeli mundur."],"shows":[]}')
  })

  it('reads the slide back and draws it once more when its text came out wrong, keeping the better one', async () => {
    const plain = await drawImage(USER, ACCOUNT, { ...INPUT, headline, example: 'tpl-isi', slide: { index: 2, count: 5, role: 'isi' }, design })
    expect(vi.mocked(generateImage)).toHaveBeenCalledTimes(1)
    expect(plain.check).toEqual({ faults: [], redrawn: false })

    vi.mocked(generateImage).mockClear()
    vi.mocked(chatCompletion).mockReset()
      .mockResolvedValueOnce('{"lines":["Cek ongkir dulu","Ongkir bikin mundur."],"shows":[]}')
      .mockResolvedValueOnce('{"lines":["Cek ongkir dulu","Ongkir mahal bikin pembeli mundur."],"shows":[]}')
    const fixed = await drawImage(USER, ACCOUNT, { ...INPUT, headline, example: 'tpl-isi', slide: { index: 2, count: 5, role: 'isi' }, design })
    expect(vi.mocked(generateImage)).toHaveBeenCalledTimes(2)
    expect(vi.mocked(generateImage).mock.calls[1][0].prompt).toContain('had these faults; fix them: words missing or misspelt: mahal, pembeli')
    expect(fixed.check).toEqual({ faults: [], redrawn: true, first: ['words missing or misspelt: mahal, pembeli'] })
    expect(fixed.prompt).toContain('fix them')
    expect(imageLog(fixed)).toMatchObject({ check: { redrawn: true } })
  })

  it('keeps the slide without a redraw when only its subject came out wrong', async () => {
    vi.mocked(chatCompletion).mockResolvedValue('{"lines":["Cek ongkir dulu","Ongkir mahal bikin pembeli mundur."],"shows":["townhouse"]}')
    const drawn = await drawImage(USER, ACCOUNT, {
      ...INPUT, headline: composeSlots({ ...DEFAULT_SYSTEM, subjects: ['townhouse'] }, [{ key: 'judul', text: 'Cek ongkir dulu' }, { key: 'isi', text: 'Ongkir mahal bikin pembeli mundur.' }]),
      example: 'tpl-isi', scene: 'a parcel on a desk', slide: { index: 2, count: 5, role: 'isi' }, design,
    })
    expect(vi.mocked(generateImage)).toHaveBeenCalledTimes(1)
    expect(drawn.check).toEqual({ faults: ['shows townhouse from the template, which is not this slide\'s topic'], redrawn: false })
  })

  it('keeps the slide when it cannot be read back', async () => {
    vi.mocked(chatCompletion).mockRejectedValue(new Error('down'))
    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, headline, example: 'tpl-isi', slide: { index: 2, count: 5, role: 'isi' }, design })
    expect(vi.mocked(generateImage)).toHaveBeenCalledTimes(1)
    expect(drawn.check).toBeUndefined()
  })

  it('sends every template slide, then the cover and the slide before, and asks for 4:5 straight away', async () => {
    const drawn = await drawImage(USER, ACCOUNT, { ...INPUT, headline, example: 'tpl-isi', slide: { index: 3, count: 5, role: 'isi' }, design })

    const request = vi.mocked(generateImage).mock.calls[0][0]
    expect(request.size).toBe('1122x1402')
    expect(request.images).toEqual([dataUrl('C', 100), dataUrl('I', 100), dataUrl('A', 100), dataUrl('S', 100), dataUrl('V', 100)])
    expect(drawn).toMatchObject({ sent: ['example', 'example', 'example', 'sibling', 'sibling'], pola: true, logoArea: false })
    expect(drawn.prompt).toContain('image1, image2 and image3 are the cover, an inner slide and the closing slide of one carousel template')
    expect(drawn.prompt).toContain('image4 is slide 1 of THIS carousel, already finished, and image5 is the slide just before this one')
    expect(drawn.prompt).toContain('- headline (')
    expect(drawn.prompt).toContain('"Cek ongkir dulu"')
    expect(drawn.prompt).not.toContain('[judul]')
    expect(drawn.prompt).toContain("Keep the template's own colours exactly")
  })

  it('keeps the template\'s own colours over the brand\'s when the post asks for them, unless a palette is picked', async () => {
    vi.mocked(getBrandVisual).mockResolvedValue({ ...BRAND, colors: [{ hex: '#151515', role: 'latar' }, { hex: '#ffd60a', role: 'utama' }] })
    const slide = { ...INPUT, headline, example: 'tpl-isi', slide: { index: 2, count: 5, role: 'isi' as const }, design }
    expect((await drawImage(USER, ACCOUNT, slide)).prompt).toContain('Background #151515')
    const own = await drawImage(USER, ACCOUNT, { ...slide, original: true })
    expect(own.prompt).toContain("Keep the template's own colours exactly")
    expect(own.prompt).not.toContain('#ffd60a')
    expect((await drawImage(USER, ACCOUNT, { ...slide, original: true, palette: 'terakota' })).prompt).not.toContain("Keep the template's own colours")
  })

  it('puts the owner\'s real photo on the slide and never asks for a picture of its subject', async () => {
    const photo = ownPhoto('Genset', dataUrl('G', 100))
    vi.mocked(loadSlidePhotos).mockReset().mockResolvedValue([photo])
    vi.mocked(placePhotos).mockReset().mockResolvedValue({ bytes: PLACED, areas: [AREA] })
    const group = '00000000-0000-4000-8000-000000000091'
    const slide = { ...INPUT, headline, productGroupIds: [group], photoIds: ['foto-1'], example: 'tpl-isi', slide: { index: 3, count: 5, role: 'isi' as const }, design }
    const drawn = await drawImage(USER, ACCOUNT, slide)
    expect(vi.mocked(loadSlidePhotos).mock.calls[0][2]).toMatchObject({ groupIds: [group], photoIds: ['foto-1'] })
    expect(drawn.prompt).toContain('image5, a portrait photo')
    expect(drawn.prompt).not.toContain(INPUT.scene)
    expect(drawn.bytes).toBe(PLACED)

    expect((await drawImage(USER, ACCOUNT, { ...slide, productGroupIds: [], photoIds: [] })).prompt).not.toContain('PHOTO AREA')
    vi.mocked(loadSlidePhotos).mockReset().mockResolvedValue([])
  })

  it('draws the second slide from the cover alone and an edit from the plain text', async () => {
    await drawImage(USER, ACCOUNT, { ...INPUT, headline, example: 'tpl-isi', slide: { index: 2, count: 5, role: 'isi' }, design })
    expect(vi.mocked(generateImage).mock.calls[0][0].images).toHaveLength(4)

    const edited = await drawImage(USER, ACCOUNT, { ...INPUT, headline, design, slide: { index: 2, count: 5, role: 'isi' }, edit: { image: dataUrl('E', 10), instruction: 'perbesar', change: '' } })
    expect(edited.prompt).toContain('"Cek ongkir dulu\nOngkir mahal bikin pembeli mundur."')
    expect(edited.prompt).not.toContain('[sistem]')
  })
})

describe('imageErrorMessage', () => {
  it('names an unreadable image', () => {
    expect(imageErrorMessage(new SlideImageError('Input buffer contains unsupported image format'))).toBe(
      'Gambar dari layanan AI tidak bisa dibaca. Coba lagi.',
    )
  })

  it('tells the owner what to do when no image came, without the provider’s own words', () => {
    const refused = 'AI tidak bisa membuat gambar ini. Ubah instruksinya, lalu coba lagi.'
    expect(imageErrorMessage(new RouterApiError('Codex did not return an image.', 200))).toBe(refused)
    expect(imageErrorMessage(new RouterApiError('rejected by the safety system', 400))).toBe(refused)
    // The service's own trouble: the owner's instructions are fine.
    expect(imageErrorMessage(new RouterApiError('model is not supported', 400))).toBe('Layanan AI sedang bermasalah. Coba lagi nanti.')
  })

  it('falls back to the AI messages', () => {
    expect(imageErrorMessage(new RouterApiError('x', 413))).toContain('terlalu besar')
    expect(imageErrorMessage(new AiLimitError('Langganan tidak aktif.'))).toBe('Langganan tidak aktif.')
  })
})

describe('slide roles in the prompt', () => {
  it('tells the model which slide it makes and which slide of the reference to follow', () => {
    const prompt = buildImagePrompt({ ...INPUT, slide: { index: 5, count: 5, role: 'cta' } }, null, [
      { kind: 'reference', label: 'cta' },
    ])

    expect(prompt).toContain('This is the closing call-to-action slide.')
    expect(prompt).toContain("image1 is the CTA slide of the owner's reference carousel, the design the owner chose for this post. Take its look")
  })

  it('takes the role the plan gave the slide, not its place', () => {
    const prompt = buildImagePrompt({ ...INPUT, slide: { index: 3, count: 3, role: 'isi' } }, null, [])

    expect(prompt).toContain('This is an inner content slide')
    expect(prompt).not.toContain('call-to-action')
  })

  it('keeps inner and CTA slides apart from the cover’s look', () => {
    const prompt = (role: 'cover' | 'isi' | 'cta') => buildImagePrompt({ ...INPUT, slide: { index: 2, count: 5, role } }, null, [])

    expect(prompt('cover')).toContain('This is the cover slide')
    expect(prompt('cover')).not.toContain('Do not repeat the cover’s hook layout')
    expect(prompt('isi')).toContain('Do not repeat the cover’s hook layout')
    expect(prompt('cta')).toContain('Do not repeat the cover’s hook layout')
    expect(prompt('isi')).not.toContain('hero title')
    expect(prompt('isi')).toContain('All slides share one design system')
    expect(prompt('isi')).toContain('each have their own layout for their role')
  })

  it('describes the inner slide of a reference', () => {
    expect(
      buildImagePrompt({ ...INPUT, slide: { index: 3, count: 5, role: 'isi' } }, null, [{ kind: 'reference', label: 'isi' }]),
    ).toContain("image1 is an inner content slide of the owner's reference carousel")
  })

  it('keeps the neutral reference wording for a single photo', () => {
    const prompt = buildImagePrompt(INPUT, null, [{ kind: 'reference', label: 'single' }])

    expect(prompt).toContain('image1 is a design reference: follow its style, composition and mood')
  })
})
