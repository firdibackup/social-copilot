import sharp from 'sharp'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoostStory } from '../boost-script'
import { chatCompletion, RouterApiError } from '../nine-router'
import type { MediaHit } from './options'
import { textHeight } from './defaults'
import { SUPER_PRESETS } from './presets'
import { buildReelDoc, fillSpeed, filmShare, markWords, STILL_MS, type ReelPart, type ReelVisual } from './reel-doc'
import { parseReelPicks } from './reel-judge'
import { askWriters, narrationIssues, NARRATORS, readNarration, scenesOf, writeNarration } from './reel-narration'
import type { NarrationLine } from './reel-text'
import { reelSourceLabel } from './reel-prompt'
import { isGriefOrCrime, readDress, writeReelScript } from './reel-script'
import { sharpHit, uprightPart } from './reel-search'
import { closerPoint, pointAt } from './reel-visuals'
import { clipSpans, docAssetIds, docDurationMs } from './timeline'
import { parseVideoDoc } from './validate'

vi.mock('../nine-router', async (original) => ({ ...await original<typeof import('../nine-router')>(), chatCompletion: vi.fn() }))
const ask = vi.mocked(chatCompletion)
beforeEach(() => { ask.mockReset() })

const story: BoostStory = {
  title: 'Harga kopi naik 12,5 persen', summary: 'Kedai kecil mulai menaikkan harga.', url: 'https://berita.test/kopi', source: 'Berita Uji', date: '15 Desember 2026',
  article: 'Harga biji kopi naik menjadi Rp1.500.000 per karung pada 2026. Penyebabnya panen di Lampung gagal karena hujan. Pedagang di Jakarta mulai menaikkan harga secangkir kopi. Petani menunggu musim panen berikutnya.',
}
const signal = new AbortController().signal

const spoken = [
  'Kok bisa harga kopi naik padahal peminumnya tetap?',
  'Harga biji kopi sekarang naik 12,5 persen.',
  'Satu karungnya jadi Rp1.500.000.',
  'Kenaikan itu akhirnya terasa juga sampai kedai kecil di Jakarta.',
  '# Kenapa panennya gagal?',
  'Di Lampung hujan turun terus waktu buahnya harus dipetik.',
  'Buah kopi rusak di pohonnya, jadi biji yang akhirnya sampai ke pasar tinggal sedikit.',
  'Pedagang akhirnya berebut barang yang sama, dan harganya terus terdorong naik.',
  'Kedai kecil lalu cuma punya dua pilihan, menaikkan harga atau menipiskan untung.',
  'Petaninya juga tidak ikut untung, karena hasil kebunnya sendiri berkurang banyak.',
  'Jadi, kopimu mahal karena panennya gagal, bukan karena kedainya serakah.',
  'Kalau harganya nanti naik lagi, kamu tetap mau beli?',
]
const narration = (lines: readonly string[] = spoken) => ['TANYA: Kenapa kopi mahal?', 'INTI: Panen gagal.', '', ...lines].join('\n')
const issuesOf = (lines: readonly string[], about = story) => narrationIssues(readNarration(narration(lines)), about, 'id', 'ringkas').join(' ')

describe('narration', () => {
  it('reads question, gist and lines, with a short "# " line as a chapter', () => {
    const read = readNarration('```\n' + narration(['1. Kopi "naik".', '- Panen gagal.', '# Kenapa bisa?', '# Ini judul bab yang terlalu panjang untuk sebuah bab.', 'Selesai.']) + '\n```')
    expect(read).toEqual({ question: 'Kenapa kopi mahal?', gist: 'Panen gagal.', lines: [
      { text: 'Kopi naik.', chapter: false }, { text: 'Panen gagal.', chapter: false }, { text: 'Kenapa bisa?', chapter: true },
      { text: 'Ini judul bab yang terlalu panjang untuk sebuah bab.', chapter: false }, { text: 'Selesai.', chapter: false },
    ] })
    expect(() => readNarration('Maaf, saya tidak bisa.')).toThrow()
  })

  it('finds nothing wrong with a story that is told whole', () => {
    expect(issuesOf(spoken)).toBe('')
  })

  it.each([
    ['a number the story does not have', 'Kenaikannya 40 persen dalam setahun.', '40'],
    ['talk about the film instead of what happened', 'Menurut unggahan itu, kopi makin mahal.', 'membicarakan unggahan'],
    ['a day that is over tomorrow', 'Harganya naik hari ini.', 'hari ini'],
    ['a sentence nobody can follow by ear', `${'kopi '.repeat(25)}naik.`, 'terlalu panjang'],
    ['a second conclusion', 'Intinya, panennya gagal.', 'dua kali'],
  ])('sends back %s', (_name, line, told) => {
    expect(issuesOf([...spoken.slice(0, 7), line, ...spoken.slice(7)])).toContain(told)
  })

  it('sends back a story that stops at a chapter', () => {
    expect(issuesOf([...spoken, '# Lalu bagaimana?'])).toContain('berhenti di baris bab')
  })

  it('sends back a chapter that is a title instead of a question', () => {
    expect(issuesOf(spoken)).not.toContain('Baris bab')
    expect(issuesOf(spoken.map((line) => line === '# Kenapa panennya gagal?' ? '# Panen dan gudang kopi' : line))).toContain('Baris bab "Panen dan gudang kopi" janggal')
  })

  it('gives the hook a scene of its own and opens one at every chapter, without losing a word', () => {
    const { lines } = readNarration(narration())
    const scenes = scenesOf({ lines })
    expect(scenes[0]).toEqual({ text: spoken[0], chapter: 0 })
    expect(scenes.filter(({ chapter }) => chapter)).toMatchObject([{ chapter: 3, text: expect.stringMatching(/^Kenapa panennya gagal\? Di Lampung/) }])
    expect(scenes.map(({ text }) => text).join(' ')).toBe(lines.map(({ text }) => text).join(' '))
    const long = Array.from({ length: 40 }, (_, at): NarrationLine => ({ text: `Kalimat ${at} yang cukup panjang untuk satu adegan penuh.`, chapter: false }))
    // Twelve scenes for a short reel; a long one gets more, or a scene would last too long.
    expect(scenesOf({ lines: long.slice(0, 24) }).length).toBeLessThanOrEqual(12)
    expect(scenesOf({ lines: long }).length).toBeLessThanOrEqual(18)
  })
})

describe('writers', () => {
  it('goes to the next model when one is spent or signed out, and stops at any other error', async () => {
    ask.mockRejectedValueOnce(new RouterApiError('spent', 429)).mockResolvedValueOnce('halo')
    expect(await askWriters(NARRATORS, [], signal)).toBe('halo')
    expect(ask.mock.calls.map(([, model]) => model)).toEqual([...NARRATORS])
    ask.mockReset().mockRejectedValue(new TypeError('bug'))
    await expect(askWriters(NARRATORS, [], signal)).rejects.toThrow('bug')
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('keeps the editor\'s version, and leaves out a sentence that stays wrong', async () => {
    const wrong = narration([...spoken.slice(0, 3), 'Kenaikannya 40 persen dalam setahun.', ...spoken.slice(3)])
    ask.mockResolvedValueOnce(narration(spoken.toReversed())).mockResolvedValue(wrong)
    const { lines, thin } = await writeNarration(story, 'id', signal, 'ringkas')
    expect(thin).toBe(false)
    expect(lines.map(({ text }) => text)).toEqual(spoken.map((line) => line.replace('# ', '')))
    // A draft, the editor, and no more than three mends.
    expect(ask).toHaveBeenCalledTimes(5)
  })

  it('refuses a story too thin to tell', async () => {
    ask.mockResolvedValue(narration(['Kopi naik.', 'Panen gagal.', 'Hujan turun.', 'Harga naik.']))
    await expect(writeNarration(story, 'id', signal)).rejects.toMatchObject({ code: 'script' })
  })
})

describe('scenes made ready', () => {
  const scenes = [{ text: 'Harga kopi naik 12,5 persen.', chapter: 0 }, { text: 'Kenapa bisa? Panen di Lampung gagal.', chapter: 2 }]
  const caption = 'Harga kopi naik, kenapa?\nPanen di Lampung gagal karena hujan.\nKamu tetap beli?\nSumber: Berita Uji (https://berita.test/kopi)\n#kopi #lampung #petani'
  const row = (no: number, suara: string, more: object = {}) => ({ no, suara, kunci: ['Lampung', 'tidak ada'], visual: { jenis: 'gambar_ai', kata_kunci: ['coffee beans', 'coffee beans'], adegan_ai: 'coffee', produk: '' }, ...more })
  const answer = (more: object = {}, rows = [row(1, 'Harga kopi naik {12,5 persen|dua belas koma lima persen}.', { kunci: ['12,5 persen'] }), row(2, scenes[1].text)]) =>
    JSON.stringify({ sensitif: false, duka: false, kejahatan: false, produk_utama: '', adegan: rows, kata_kunci_utama: 'harga kopi', caption, judul_sampul: 'Kenapa harga kopi naik terus?', ...more })
  const read = (more: object = {}, rows?: ReturnType<typeof row>[], about = story) => readDress(answer(more, rows), scenes, about, 'id')

  it('adds the voice, the pictures and what stands out, and never changes a word', () => {
    const { script, issues } = read()
    expect(issues).toEqual([])
    expect(script.scenes).toMatchObject([
      { voice: 'Harga kopi naik 12,5 persen.', say: 'Harga kopi naik {12,5 persen|dua belas koma lima persen}.', queries: ['coffee beans'], picture: 'gambar_ai', mark: { keys: ['12,5 persen'] } },
      { voice: scenes[1].text, say: scenes[1].text, mark: { chapter: 2, keys: ['Lampung'] } },
    ])
    const changed = read({}, [row(1, 'Harga kopi melonjak {12,5 persen|dua belas koma lima persen}.'), row(2, 'Kenapa bisa? Panen di {Lampung|Medan} gagal.')])
    expect(changed.script.scenes[0]).toMatchObject({ voice: scenes[0].text, say: scenes[0].text })
    expect(changed.issues.join(' ')).toContain('kata demi kata')
    expect(read({}, [row(1, scenes[0].text)]).issues.join(' ')).toMatch(/angka di luar penanda.*Adegan 2 belum ada/)
  })

  it('writes a caption people can find: the topic first, the source once, topic tags last', () => {
    expect(read().script.caption).toBe('Harga kopi naik, kenapa?\nPanen di Lampung gagal karena hujan.\nKamu tetap beli?\n\nSumber: Berita Uji (https://berita.test/kopi)\n\n#kopi #lampung #petani')
    const loose = read({ caption: 'Kenapa makin mahal?\nNaik 90 persen. Panen gagal.\n#fyp #viral #kopi #lampung #petani #jakarta #panen #hujan' })
    expect(loose.script.caption).toBe('Kenapa makin mahal?\nPanen gagal.\n\nSumber: Berita Uji (https://berita.test/kopi)\n\n#kopi #lampung #petani #jakarta #panen')
    expect(loose.issues).toEqual(['Baris pertama caption harus memuat "harga kopi".'])
    expect(read({ caption: `Harga kopi ${'naik '.repeat(30)}` }).issues).toEqual(['Baris pertama caption paling banyak 100 huruf.', 'Caption ditutup 3 sampai 5 hashtag topik.'])
    expect(read({ kata_kunci_utama: 'harga teh' }).issues.join(' ')).toContain('kata_kunci_utama')
    expect(read().script.cover).toBe('Kenapa harga kopi naik terus?')
    for (const [judul_sampul, issue] of [['Dompetmu siap?', 'memuat "harga kopi"'], ['Harga kopi naik 90 persen', 'angka'], [`Harga kopi ${'naik '.repeat(12)}`, '60 huruf']]) {
      const { script, issues } = read({ judul_sampul })
      expect([script.cover, issues.length]).toEqual([story.title, 1])
      expect(issues[0]).toContain(issue)
    }
    // It tells what happened, not what its source says; the source line itself is fine.
    expect(read({ caption: 'Harga kopi naik, kenapa?\nMateri sumber menyebut panen gagal.\n#kopi #lampung #petani' }).issues)
      .toEqual(['Caption: "Materi sumber menyebut panen gagal." membicarakan sumbernya. Ceritakan kejadiannya langsung.'])
    // Without any caption the opening words and the source stand in for it.
    expect(read({ caption: '' }).script.caption).toBe('Harga kopi naik 12,5 persen.\n\nSumber: Berita Uji (https://berita.test/kopi)')
  })

  it('draws for a fraud, never for a death, whatever words the story is told in', () => {
    const told = (title: string, more: object = {}) => {
      const { crime, mayDraw, grief, offLimits, scenes: [first] } = read(more, undefined, { ...story, title }).script
      return [crime, mayDraw, grief, offLimits, first.picture]
    }
    expect(told('Pedagang ditipu pembeli', { sensitif: true, kejahatan: true })).toEqual([true, true, false, true, 'gambar_ai'])
    expect(told('Pencuri tewas dikeroyok')).toEqual([true, false, true, true, 'commons_foto'])
    expect(told('Cara cegah kebakaran dari power bank', { sensitif: true })).toEqual([false, false, false, false, 'commons_foto'])
    expect(told('Kebakaran di Kaligua')).toEqual([false, false, true, true, 'commons_foto'])
    expect(told(story.title)).toEqual([false, true, false, false, 'gambar_ai'])
  })

  it('stops for good at a story no Reels is made of', async () => {
    ask.mockImplementation(async (messages) => (String(messages[0].content).startsWith('Kamu penulis') ? narration() : answer({ kejahatan: true })))
    const approved = readNarration(narration()).lines
    await expect(writeReelScript(story, null, 'id', signal, approved)).rejects.toMatchObject({ code: 'story_sensitive' })
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it('names the source with its day, in the language of the reel', () => {
    expect(reelSourceLabel({ ...story, date: '' }, 'id')).toBe('Sumber: Berita Uji')
    expect([reelSourceLabel(story, 'mixed'), reelSourceLabel({ ...story, date: '15 December 2026' }, 'en')]).toEqual(['Sumber: Berita Uji · 15 Desember 2026', 'Source: Berita Uji · 15 December 2026'])
  })
})

describe('stories no Reels is made of', () => {
  it('knows by itself which stories are not for a Reels, and leaves advice to the writer', () => {
    const refused = (title: string, article = '') => isGriefOrCrime({ title, summary: '', article })
    for (const title of ['Gempa guncang Cianjur', 'Kecelakaan beruntun di Tol Cipularang', 'Polisi tangkap pelaku penipuan QRIS', 'Kabar duka dari dunia musik', 'Gunung Semeru erupsi lagi', 'Two killed in a factory fire', 'Dua pria mencuri motor di Depok', 'Polisi sita uang palsu']) expect([title, refused(title)]).toEqual([title, true])
    for (const title of ['Harga kopi naik 12,5 persen', 'Banjir promo akhir tahun di Jakarta', 'Suka duka jualan daring', 'Cara mencegah kebakaran dari power bank', 'Tips hindari penipuan belanja daring', '9 tas yang kembali mencuri perhatian', 'Tanda berlebihan memakai bulu mata palsu']) expect([title, refused(title)]).toEqual([title, false])
    expect(refused('Pabrik di Karawang berhenti', 'Satu orang meninggal setelah mesin roboh.')).toBe(true)
    expect(refused('Pabrik di Karawang berhenti', `${'Produksinya pindah ke Subang. '.repeat(20)}Pendirinya meninggal pada 1990.`)).toBe(false)
  })
})

describe('reel pictures', () => {
  it('keeps only what fits the sentence, best first, and never a picture it turned down', () => {
    const answer = {
      gambar: [{ no: 1, isi: 'uap di atas mangkuk', tolak: false }, { no: 2, isi: 'layar berbahasa Spanyol', tolak: true }],
      adegan: [[{ no: 1, cocok: 7, umum: true }, { no: 3, cocok: 9 }, { no: 3, cocok: 8 }], [{ no: 2, cocok: 10 }, { no: 4, cocok: 6 }, { no: 99, cocok: 9 }], 'x', [{ no: 1, cocok: 8 }, null, 5]],
    }
    const picks = parseReelPicks(JSON.stringify(answer), 5, 8)
    expect(picks.scenes).toEqual([[{ index: 2, fit: 9, general: false, shows: [] }, { index: 0, fit: 7, general: true, shows: [] }], [], [], [{ index: 0, fit: 8, general: false, shows: [] }], []])
    expect(picks.rejected).toEqual(new Set([1]))
    expect(parseReelPicks('{"adegan": []}', 1, 8).scenes).toEqual([[]])
    expect(() => parseReelPicks('tidak tahu', 2, 8)).toThrow()
  })

  it('takes a picture of something named only when its caption or its own words say so', () => {
    const titles = ['Rastrelliger kanagurta, ikan kembung', 'Scomberomorus commerson di pasar', 'Ikan segar']
    const picks = (khusus: object, terbaca = '') => parseReelPicks(JSON.stringify({
      gambar: [{ no: 3, isi: 'ikan', terbaca }], adegan: [{ khusus, gambar: [1, 2, 3].map((no) => ({ no, cocok: 9 })) }],
    }), 1, 3, undefined, (index) => titles[index]).scenes[0].map(({ index, general }) => [index, general])
    const fish = { nama: ['tenggiri', 'Scomberomorus commerson'], jenis: 'jenis' }
    expect(picks(fish)).toEqual([[1, false]])
    expect(picks(fish, 'TENGGIRI 90.000/kg')).toEqual([[1, false], [2, false]])
    // Any concert may stand for this one, as an illustration, unless the words on it say it is this one.
    const concert = { nama: ['konser BTS', 'BTS'], jenis: 'acara' }
    expect(picks(concert)).toEqual([[0, true], [1, true], [2, true]])
  })

  it('knows which of two things in one sentence each picture shows', () => {
    const answer = { gambar: [], adegan: [{ benda: ['Android', 'iOS'], gambar: [{ no: 1, cocok: 9, benda: ['android'] }, { no: 2, cocok: 8, benda: ['iOS ', 'Android'] }, { no: 3, cocok: 7, umum: true }] }, { benda: ['ponsel'], gambar: [{ no: 1, cocok: 9, benda: ['ponsel'] }] }] }
    const picks = parseReelPicks(JSON.stringify(answer), 3, 3)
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

describe('markWords', () => {
  it('marks the chapter words as a card and the key words wherever they are said, whatever their punctuation', () => {
    const words = 'Kenapa bisa? Harga naik 12,5 persen, kata petani.'.split(' ').map((text, at) => ({ text, startMs: at * 100, endMs: at * 100 + 100 }))
    const marked = markWords(words, { chapter: 2, keys: ['12,5 persen', 'Petani', 'pedagang'] })
    expect(marked.map(({ card, key }) => (card ? 'c' : key ? 'k' : '-')).join('')).toBe('cc--kk-k')
    expect(markWords(words)).toEqual(words)
  })
})

describe('reel document', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const visual = (n: number, kind: 'image' | 'video' = 'image'): ReelVisual => ({ assetId: id(n), kind, durationMs: kind === 'video' ? 4000 : 0, whole: false, focus: { x: 0.5, y: 0.4 }, credit: `Foto ${n} / CC BY`, sourceUrl: 'https://commons.test/x' })
  const film = (n: number) => visual(n, 'video')
  const voice = 'Harga naik'
  const part = (n: number, durationMs: number, visuals: ReelVisual[] = [visual(n * 10)], mark?: ReelPart['scene']['mark']): ReelPart => ({
    scene: { voice, say: voice, motion: 'zoomIn', transition: 'none', mark }, voice: { assetId: id(n), durationMs, words: [{ text: 'Harga', startMs: 0, endMs: 300 }, { text: 'naik', startMs: 300, endMs: durationMs }] }, visuals,
  })
  const plain = { voiceName: 'id-ID-ArdiNeural', ratePct: 0, calm: false, source: '', look: { colors: [], locale: 'id' as const } }
  const parts = [part(1, 3000), part(2, 6000, [film(20), visual(21)], { chapter: 1, keys: ['naik'] }), part(3, 4000, [])]
  const doc = buildReelDoc(parts, { ...plain, source: 'Sumber: Berita Uji' })
  const saved = (made: typeof doc) => parseVideoDoc(JSON.parse(JSON.stringify(made)))

  it('has the spoken words as its only big text, and who made what small and faint at the very bottom', () => {
    expect(doc.captions).toMatchObject({ on: true, preset: SUPER_PRESETS[0].look.preset, y: SUPER_PRESETS[0].look.y })
    expect(doc.captions.words.filter(({ card, key }) => card || key)).toMatchObject([{ text: 'Harga', card: true }, { text: 'naik', key: true }])
    expect(new Set(doc.texts.map((item) => item.text))).toEqual(new Set(['Sumber: Berita Uji', 'Foto 10 / CC BY', 'Foto 20 / CC BY', 'Foto 21 / CC BY']))
    for (const item of doc.texts) {
      expect(item.style.size).toBeLessThan(0.03)
      expect(item.transform.opacity).toBeLessThanOrEqual(0.7)
      expect(item.transform.y - textHeight(item, '9:16') / 2).toBeGreaterThan(0.88)
      expect(item.transform.y + textHeight(item, '9:16') / 2).toBeLessThan(0.99)
    }
  })

  it.each(SUPER_PRESETS.map(({ id }) => id))('can be saved in the text style %s', (textStyle) => {
    const made = buildReelDoc(parts, { ...plain, textStyle })
    expect(made.captions).toMatchObject(SUPER_PRESETS.find(({ id }) => id === textStyle)!.look)
    expect(saved(made)).toEqual(made)
  })

  it('takes the first style when it is told of one it does not know', () => {
    expect(buildReelDoc(parts, { ...plain, textStyle: 'klasik' }).captions).toEqual(buildReelDoc(parts, plain).captions)
  })

  it('knows how much of it is film', () => {
    expect(filmShare(buildReelDoc([part(1, 4000, [film(20)]), part(2, 4000, [film(20)])], plain))).toBe(1)
    expect(filmShare(buildReelDoc([part(1, 4000), part(2, 4000)], plain))).toBe(0)
    expect(filmShare(buildReelDoc([part(1, 9000, [visual(10)]), part(2, 9000, [film(20)])], plain))).toBeCloseTo(0.5, 1)
  })

  it('plays a film behind words without a picture, else the picture of the scene beside it', () => {
    const four = [part(1, 3000, [film(10)]), part(2, 3000, [film(20)]), part(3, 3000, []), part(4, 3000)]
    const at = (made: typeof doc, scene: number) => made.clips[made.clips.findIndex(({ id }) => id === made.audio[scene].voice!.clipId)]
    expect(at(buildReelDoc(four, plain), 2)).toMatchObject({ media: { kind: 'video', assetId: id(10), volume: 0 }, look: { brightness: 0 }, credit: 'Foto 10 / CC BY', sourceUrl: 'https://commons.test/x' })
    expect(at(buildReelDoc(four, { ...plain, calm: true }), 2).media).toMatchObject({ assetId: id(20) })
    // No film long enough for the scene.
    expect(at(buildReelDoc([part(1, 9000, [visual(10)]), part(2, 9000, [])], plain), 1).media).toMatchObject({ kind: 'image', assetId: id(10) })
    expect(buildReelDoc([part(1, 3000, [])], plain).clips[0].media).toMatchObject({ kind: 'color', color: '#1c1f2a' })
  })

  it('stands a wide photo in a frame over film, and credits both', () => {
    const wide = { ...visual(20), whole: true, wide: { aspect: 1.5 } }
    const made = buildReelDoc([part(1, 3000, [film(10)]), part(2, 3000), part(3, 6000, [wide])], plain)
    const shots = made.clips.filter(({ frame }) => frame)
    expect(shots.map((clip) => clip.frame!.film)).toMatchObject(shots.map(() => ({ assetId: id(10), volume: 0 })))
    // It goes on in the second shot where the first left it.
    expect(shots[1].frame!.film!.trimStartMs).toBeGreaterThan(shots[0].frame!.film!.trimStartMs)
    expect(shots[0].credit).toBe('Foto 20 / CC BY\nFoto 10 / CC BY')
    expect(made.texts.map((item) => item.text)).toContain(shots[0].credit)
    expect(docAssetIds(made)).toContain(id(10))
    expect(saved(made)).toEqual(made)
  })

  it.each(['none', 'fade'] as const)('starts every scene exactly when its voice does, with the transition %s', (transition) => {
    const made = buildReelDoc(parts.map((one) => ({ ...one, scene: { ...one.scene, transition } })), plain)
    const spans = clipSpans(made)
    expect(made.audio.map((item) => spans.find(({ clip }) => clip.id === item.voice?.clipId)!.startMs)).toEqual([0, 3000, 9000])
    expect(made.audio.map((item) => item.startMs)).toEqual([0, 3000, 9000])
    expect(docDurationMs(made)).toBe(9000 + 4000 + 900)
    expect(made.captions.words[2]).toMatchObject({ text: 'Harga', startMs: 3000, endMs: 3300 })
    expect(new Set(docAssetIds(made))).toEqual(new Set([id(1), id(2), id(3), id(10), id(20), id(21)]))
  })

  it('holds no still picture longer than four seconds, and keeps the news photo whole', () => {
    const { clips } = buildReelDoc([part(1, 8000, [{ ...visual(1), whole: true }]), part(2, 8000, [film(2)]), part(3, 3000)], plain)
    const stills = clips.filter((clip) => clip.media.kind === 'image')
    expect(Math.max(...stills.map((clip) => clip.durationMs))).toBeLessThanOrEqual(STILL_MS)
    expect(stills.every((clip) => clip.motion !== 'none')).toBe(true)
    const whole = clips.filter(({ fit }) => fit === 'blur')
    expect(new Set(whole.map((clip) => clip.zoom)).size).toBe(3)
    expect(whole.every((clip) => clip.motion.startsWith('zoom'))).toBe(true)
    // The closer shot goes to the point the reviewer named, the first one keeps the frame that was approved.
    expect(buildReelDoc([part(1, 5000, [{ ...visual(1), close: { x: 0.7, y: 0.3 } }])], plain).clips.map((clip) => clip.focus.x)).toEqual([0.5, 0.7])
  })

  it('slows a short film down to half speed at most', () => {
    expect([fillSpeed(5000, 4000), fillSpeed(3000, 4000), fillSpeed(1000, 4000)]).toEqual([1, 0.75, null])
  })

  it('puts quiet music under the voice for the whole reel, and none without a track', () => {
    const music = buildReelDoc(parts, { ...plain, music: { assetId: id(90), durationMs: 8000 } }).audio.filter((item) => item.role === 'music')
    expect(music.map((item) => [item.startMs, item.durationMs, item.fadeInMs, item.fadeOutMs])).toEqual([[0, 8000, 800, 150], [8000, 5900, 150, 1500]])
    expect(music.every((item) => item.duck && item.volume <= 0.52)).toBe(true)
    expect(doc.audio.some((item) => item.role === 'music')).toBe(false)
  })
})
