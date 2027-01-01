import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { buildCarouselChatMessages, buildPostChatMessages, readCarouselAnswer, readPostAnswer, unsureWords } from './buat-chat'
import { changedSlides, changeUndone, markAsked, readChatTurns, sameSlides, swapSlides } from './buat-chat-options'

const SLIDES = [
  { label: 'Hook', title: 'Kopi pahit?', body: '', visual: 'Cangkir kopi hitam' },
  { label: 'Isi', title: 'Giling lebih kasar', body: 'Ekstraksi berlebih bikin pahit.' },
]

describe('the script answer', () => {
  it('reads the reply and the whole script, picture instructions included', () => {
    const answer = '**BALASAN:** Gambar slide 2 kuganti — jadi kucing.\n\n**SKRIP:**\nSlide 1 — Hook\nKopi pahit?\nGambar: Cangkir kopi hitam\n\nSlide 2 — Isi\nGiling lebih kasar\nEkstraksi berlebih bikin pahit.\nGambar: Kucing oranye menjaga gilingan'
    expect(readCarouselAnswer(answer)).toEqual({
      reply: 'Gambar slide 2 kuganti, jadi kucing.',
      slides: [SLIDES[0], { ...SLIDES[1], visual: 'Kucing oranye menjaga gilingan' }],
    })
  })

  it('may be words only, and nothing at all is refused', () => {
    expect(readCarouselAnswer('BALASAN: Sudah pas.')).toEqual({ reply: 'Sudah pas.', slides: null })
    expect(() => readCarouselAnswer('```\n```')).toThrow()
  })
})

describe('the post answer', () => {
  it('reads the caption, and what to ask of which slide', () => {
    const answer = 'BALASAN: Caption kupendekkan, slide 2 siap diubah.\nUBAH SLIDE 2: Ganti latar jadi **biru tua**,\nteksnya tetap.\nCAPTION:\nKopi pahit?\n\nIni sebabnya. #kopi'
    expect(readPostAnswer(answer)).toEqual({
      reply: 'Caption kupendekkan, slide 2 siap diubah.',
      wishes: [{ slide: 2, instruction: 'Ganti latar jadi biru tua, teksnya tetap.' }],
      caption: 'Kopi pahit?\n\nIni sebabnya. #kopi',
    })
    expect(readPostAnswer('BALASAN: Sudah bagus.')).toEqual({ reply: 'Sudah bagus.', wishes: [], caption: null })
  })
})

describe('what Mimo is told', () => {
  it('holds the script as it stands on the screen, and the message last', () => {
    const messages = buildCarouselChatMessages({ idea: 'Kopi pahit', brief: '', story: null, brand: 'Brand: Kopi Senja', slides: SLIDES },
      [{ from: 'owner', text: 'halo' }, { from: 'mimo', text: 'Hai.' }], 'ganti gambar slide 2', 'id')
    expect(messages.map((one) => one.role)).toEqual(['system', 'user', 'assistant', 'user'])
    expect(messages[3].content).toContain('Gambar: Cangkir kopi hitam')
    expect(String(messages[3].content).endsWith('ganti gambar slide 2')).toBe(true)
  })

  it('says which part the owner touched, and nothing about one that is gone', () => {
    const chat = { idea: '', brief: '', story: null, brand: '', slides: SLIDES }
    const told = (slide: number) => buildCarouselChatMessages({ ...chat, target: { slide, part: 'picture' } }, [], 'lebih terang', 'id')[1].content
    expect(told(1)).toContain('YANG SEDANG DIBUKA: baris "Gambar:" di Slide 2')
    expect(told(5)).not.toContain('YANG SEDANG DIBUKA')
  })

  it('names the open slide of a finished post, and no slide of a video', () => {
    const post = { brand: '', caption: 'Halo', slides: ['Kopi', ''], open: 2, hasImage: false, captionOnly: false }
    expect(buildPostChatMessages(post, [], 'ubah', 'id')[1].content).toContain('SLIDE YANG DIBUKA: 2')
    expect(buildPostChatMessages({ ...post, captionOnly: true }, [], 'ubah', 'id')[1].content).not.toContain('SLIDE YANG DIBUKA')
    const unfinished = buildPostChatMessages({ ...post, slides: [] }, [], 'ubah', 'id')[1].content
    expect(unfinished).toContain('jangan tulis UBAH SLIDE')
    expect(unfinished).not.toContain('SLIDE YANG DIBUKA')
  })
})

describe('numbers nobody gave', () => {
  it('are named, and the known ones are not', () => {
    expect(unsureWords('Diskon 40% untuk 3 cangkir', 'Beli 3 cangkir', false)).toEqual(['40%'])
  })
})

describe('the turns from a browser', () => {
  it('keep their shape and lose what is not one', () => {
    const wish = { assetId: '00000000-0000-4000-8000-000000000001', instruction: 'Ganti latar' }
    expect(readChatTurns([{ from: 'system', text: 'x' }, 3, { from: 'mimo', text: 'ok', wishes: [wish, { assetId: 'x' }], slides: { before: SLIDES, after: [] }, more: 1 }]))
      .toEqual([{ from: 'mimo', text: 'ok', wishes: [wish], slides: { before: SLIDES, after: [] } }])
    expect(readChatTurns('x')).toEqual([])
  })

  it('make a changed picture the owner’s, and leave the AI’s suggestion one', () => {
    const own = { ...SLIDES[1], visual: 'Kucing', visualAsked: true as const }
    expect(markAsked([SLIDES[0], own], [{ ...SLIDES[0], title: 'Pahit?' }, { ...SLIDES[1], visual: 'Kucing' }])).toEqual([{ ...SLIDES[0], title: 'Pahit?' }, own])
    expect(markAsked(SLIDES, [{ ...SLIDES[0], visual: 'Anjing' }, SLIDES[1]])).toEqual([{ ...SLIDES[0], visual: 'Anjing', visualAsked: true }, SLIDES[1]])
  })

  it('tell which slides changed, whatever the order', () => {
    const edited = { ...SLIDES[1], visual: 'Kucing' }
    expect([...changedSlides(SLIDES, [edited, SLIDES[0]])]).toEqual([0])
    expect(sameSlides(SLIDES, SLIDES.map((slide) => ({ visual: '', ...slide })))).toBe(true)
  })

  it('undo only what Mimo changed, and keep what the owner typed elsewhere', () => {
    const after = [{ ...SLIDES[0], title: 'Kopi terlalu pahit?' }, SLIDES[1]]
    const now = [{ ...after[0], body: 'Ketikan pemilik' }, { ...after[1], title: 'Judul pemilik' }]
    const undone = swapSlides(now, after, SLIDES)
    expect(undone.map(({ title, body }) => [title, body])).toEqual([['Kopi pahit?', 'Ketikan pemilik'], ['Judul pemilik', SLIDES[1].body]])
    expect(changeUndone(now, SLIDES, after)).toBe(false)
    expect(changeUndone(undone, SLIDES, after)).toBe(true)
    expect(swapSlides(undone, SLIDES, after).map(({ title }) => title)).toEqual(['Kopi terlalu pahit?', 'Judul pemilik'])
  })

  it('undo a slide Mimo added without losing the owner’s words on the others', () => {
    const after = [...SLIDES, { label: 'Ajakan', title: 'Simpan', body: '' }]
    const now = [{ ...SLIDES[0], title: 'Judul pemilik' }, SLIDES[1], after[2]]
    expect(swapSlides(now, after, SLIDES).map(({ title }) => title)).toEqual(['Judul pemilik', SLIDES[1].title])
  })
})
