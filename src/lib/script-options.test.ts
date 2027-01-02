import { describe, expect, it } from 'vitest'
import { cleanScriptSlide, parseScript, readScriptText, SCRIPT_VISUAL_MAX_LENGTH, scriptHeadline, scriptLines, scriptToText, splitScriptText } from './script-options'

const SLIDE = { label: 'IN', title: 'IN = Di dalam', body: '- In the room — Di dalam ruangan' }

describe('scriptHeadline', () => {
  it('puts the title above the body and leaves out an empty part', () => {
    expect(scriptHeadline(SLIDE)).toBe('IN = Di dalam\n- In the room — Di dalam ruangan')
    expect(scriptHeadline({ ...SLIDE, body: '' })).toBe('IN = Di dalam')
    expect(scriptHeadline({ ...SLIDE, title: '' })).toBe('- In the room — Di dalam ruangan')
  })
})

describe('cleanScriptSlide', () => {
  it('reads nothing from a slide without text', () => {
    expect(cleanScriptSlide({ label: 'Hook', title: ' ', body: '' })).toBeNull()
    expect(cleanScriptSlide('Hook')).toBeNull()
  })
})

describe("a slide's photos", () => {
  const photos = { by: 'owner', list: [{ id: '00000000-0000-4000-8000-000000000001', use: 'ai', note: 'Dari sudut samping' }, { id: '00000000-0000-4000-8000-000000000002', use: 'original' }] }

  it('come back from a saved draft as they were, an emptied choice included', () => {
    const script = [{ ...SLIDE, photos }, { ...SLIDE, photos: { by: 'owner', list: [] } }, SLIDE]
    expect(parseScript(JSON.parse(JSON.stringify(script)))).toEqual({ script })
  })

  it('never stop an old or odd draft from opening', () => {
    expect(parseScript([{ ...SLIDE, photos: 'foto' }, { ...SLIDE, photos: { by: 'robot' } }])).toEqual({ script: [SLIDE, SLIDE] })
  })
})

describe('parseScript', () => {
  it('accepts a script, trimmed, with CRLF as LF', () => {
    expect(parseScript([{ ...SLIDE, body: ' a\r\nb ' }])).toEqual({ script: [{ ...SLIDE, body: 'a\nb' }] })
  })

  it.each([
    ['an empty list', [], 'Skrip kosong.'],
    ['not a list', 'skrip', 'Skrip kosong.'],
    ['eleven slides', Array.from({ length: 11 }, () => SLIDE), 'Skrip maksimal 10 slide.'],
    ['a slide that is not an object', [SLIDE, 3], 'Skrip tidak valid.'],
    ['an empty slide', [SLIDE, { label: 'CTA', title: '', body: ' ' }], 'Slide 2 di skrip masih kosong.'],
  ])('refuses %s', (_label, value, error) => {
    expect(parseScript(value)).toEqual({ error })
  })

  it('refuses carousel image text over 300 code points', () => {
    const cta = { label: 'CTA', title: 'Ayo', body: '' }
    expect(parseScript([{ label: '', title: 'Judul', body: '😀'.repeat(294) }, cta])).toEqual({ script: expect.any(Array) })
    expect(parseScript([{ label: '', title: 'Judul', body: '😀'.repeat(295) }, cta])).toEqual({
      error: 'Teks slide 1 terlalu panjang untuk gambar (maksimal 300 karakter). Ringkas, atau minta Mimo meringkas.',
    })
  })

  it('lets a single post carry up to 5,000 code points', () => {
    expect(parseScript([{ label: '', title: 'Judul', body: '😀'.repeat(4994) }])).toEqual({ script: expect.any(Array) })
    expect(parseScript([{ label: '', title: 'Judul', body: '😀'.repeat(4995) }])).toEqual({
      error: 'Teks single post maksimal 5.000 karakter.',
    })
  })
})

const SCRIPT = [
  { label: 'Hook', title: 'Biaya cooling membengkak', body: 'Banyak fasilitas boros tanpa sadar.' },
  { label: '', title: 'Cek efisiensi Anda', body: '- Hubungi kami\n- Audit gratis' },
]
const SCRIPT_TEXT =
  'Slide 1 — Hook\nBiaya cooling membengkak\nBanyak fasilitas boros tanpa sadar.\n\nSlide 2\nCek efisiensi Anda\n- Hubungi kami\n- Audit gratis'

describe('scriptToText', () => {
  it('writes each slide as its slide line, its title and its body, a blank line apart', () => {
    expect(scriptToText(SCRIPT)).toBe(SCRIPT_TEXT)
  })
})

describe('readScriptText', () => {
  it('reads the text back into the same script', () => {
    expect(readScriptText(SCRIPT_TEXT)).toEqual({ intro: '', script: SCRIPT })
  })

  it('reads text without slide lines as a plain topic', () => {
    expect(readScriptText('Tips hemat listrik untuk gedung')).toBeNull()
    expect(readScriptText('Slide 2 hari lagi kami rilis')).toBeNull()
  })

  it('takes the first line after a slide line as its title and keeps the text above slide 1 apart', () => {
    expect(readScriptText('Fokus ke biaya\r\n\nslide 1: Hook\n\n  Judul  \nisi satu\n\nisi dua\n\nSLIDE 2 - CTA\nAyo cek')).toEqual({
      intro: 'Fokus ke biaya',
      script: [
        { label: 'Hook', title: 'Judul', body: 'isi satu\n\nisi dua' },
        { label: 'CTA', title: 'Ayo cek', body: '' },
      ],
    })
  })

  it('refuses a slide line without text, and a slide over what fits on the image', () => {
    expect(readScriptText('Slide 1 — Hook\n\nSlide 2 — CTA\nAyo')).toEqual({ error: 'Slide 1 di skrip masih kosong.' })
    expect(readScriptText(`Slide 1\nJudul\n${'a'.repeat(300)}\n\nSlide 2\nAyo`)).toEqual({
      error: 'Teks slide 1 terlalu panjang untuk gambar (maksimal 300 karakter). Ringkas, atau minta Mimo meringkas.',
    })
    expect(readScriptText(`Slide 1\nJudul\n${'a'.repeat(300)}`)).toMatchObject({ script: expect.any(Array) })
  })
})

describe('the picture instruction of a slide', () => {
  const visual = 'Dua cangkir kopi di meja kayu, cahaya pagi'

  it('travels with the script through its one text, under either name', () => {
    const script = [{ ...SLIDE, visual }, SLIDE]
    expect(scriptToText(script)).toContain(`Gambar: ${visual}`)
    const typed = [{ ...script[0], visualAsked: true }, SLIDE]
    expect(readScriptText(scriptToText(script))).toEqual({ intro: '', script: typed })
    expect(parseScript(typed)).toEqual({ script: typed })
    expect(readScriptText(`${scriptToText([SLIDE])}\nVisual: ${visual}`)).toEqual({ intro: '', script: [typed[0]] })
    expect(parseScript(script)).toEqual({ script })
  })

  it('may run over more lines, which never become text on the slide', () => {
    expect(splitScriptText(`Slide 1\nJudul\nIsi\nGambar: Dua cangkir\ndi meja kayu\n\nBaris lain`)?.slides[0]).toEqual({ label: '', title: 'Judul', body: 'Isi\n\nBaris lain', visual: 'Dua cangkir di meja kayu' })
    expect(splitScriptText('Slide 1\nGambar: Dua cangkir\nJudul\nIsi')?.slides[0]).toEqual({ label: '', title: 'Judul', body: 'Isi', visual: 'Dua cangkir' })
  })

  it('is one line, left out when empty, and refused when it is too long', () => {
    expect(cleanScriptSlide({ ...SLIDE, visual: ' Dua\ncangkir  ' })).toEqual({ ...SLIDE, visual: 'Dua cangkir' })
    expect(cleanScriptSlide({ ...SLIDE, visual: '  ' })).toEqual(SLIDE)
    expect(parseScript([{ ...SLIDE, visual: 'a'.repeat(SCRIPT_VISUAL_MAX_LENGTH + 1) }])).toHaveProperty('error')
  })

  it('never brings a layout line of an earlier script back', () => {
    const stored = { ...SLIDE, visual, layout: 'Judul di atas, foto penuh di bawah' }
    expect(cleanScriptSlide(stored)).toEqual({ ...SLIDE, visual })
    expect(readScriptText(`${scriptToText([SLIDE])}\nLayout: Judul di atas`)).toEqual({ intro: '', script: [SLIDE] })
  })
})

describe('scriptLines', () => {
  it('names what each line is and which slide it belongs to', () => {
    expect(scriptLines('Arahan\nSlide 1 — Hook\n\nJudul\nIsi')).toEqual([
      { kind: 'intro', slide: -1 },
      { kind: 'slide', slide: 0 },
      { kind: 'body', slide: 0 },
      { kind: 'title', slide: 0 },
      { kind: 'body', slide: 0 },
    ])
  })
})
