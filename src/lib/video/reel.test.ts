import { describe, expect, it, vi } from 'vitest'
import type { BoostStory } from '../boost-script'
import { writerCompletion } from '../content-ai'
import { textHeight } from './defaults'
import { behindWords, buildReelDoc, cardScenes, fillSpeed, nextFill, withoutTitle, type ReelPart, type ReelVisual } from './reel-doc'
import { reelSourceLabel } from './reel-prompt'
import { closeReel, parseReelAnswer, reelIssues, unknownNumbers, writeReelScript } from './reel-script'
import { parseReelPicks, uprightPart } from './reel-visuals'
import { clipSpans, docAssetIds, docDurationMs } from './timeline'
import { parseVideoDoc } from './validate'

vi.mock('../content-ai', () => ({ writerCompletion: vi.fn() }))

const story: BoostStory = {
  title: 'Harga kopi naik 12,5 persen', summary: 'Kedai kecil mulai menaikkan harga.', url: 'https://berita.test/kopi', source: 'Berita Uji', date: '15 Desember 2026',
  article: 'Harga biji kopi naik menjadi Rp1.500.000 per karung pada 2026.',
}
const line = 'Harga biji kopi naik {12,5 persen|dua belas koma lima persen} dan kedai kecil ikut merasakan'
const shown = 'Harga biji kopi naik 12,5 persen dan kedai kecil ikut merasakan'
const answer = (extra = '') => JSON.stringify({
  sensitif: false, caption: 'Kopi makin mahal.',
  adegan: Array.from({ length: 6 }, (_, index) => ({
    suara: [`Harga kopi naik ${extra}, modal ikut membesar`.replace(' ,', ','), line, line, line, line, 'Menurut Berita Uji, kedai kecil mulai menaikkan harga. Kedaimu ikut naik?'][index],
    teks_layar: ['KOPI MAKIN MAHAL', 'Modal naik', 'Biji kopi', 'Kedai kecil', 'Harga baru', 'Naik di kedai'][index], gerak: 'panLeft', transisi: ['fade', 'zoom', 'glitch', 'spin', 'melayang', 'slideUp'][index],
    visual: { jenis: index === 4 ? 'gambar_ai' : 'commons_foto', kata_kunci: ['coffee beans', 'coffee beans', 'cafe'], adegan_ai: 'kedai kopi' },
  })),
})
const signal = new AbortController().signal

describe('reel script', () => {
  it('finds numbers the story does not have, however they are written', () => {
    expect(unknownNumbers('Naik 12.5 persen jadi 1,5 juta di 2026, ada 3 hal', story)).toEqual([])
    expect(unknownNumbers('Naik 40 persen dan 2030', story)).toEqual(['40', '2030'])
    expect(unknownNumbers('Selasa, 15 Desember', { ...story, date: '', article: 'Selasa (15/12)' })).toEqual([])
  })

  it('reads the scenes and always names the source in the caption', () => {
    const script = parseReelAnswer(answer(), story, 'id')
    expect(script.scenes).toHaveLength(6)
    expect(script.scenes[0]).toMatchObject({ onScreen: 'Kopi makin mahal', queries: ['coffee beans', 'cafe'], motion: 'panLeft', picture: 'commons_foto' })
    expect(script.scenes[1]).toMatchObject({ voice: shown, say: line })
    // None into the first, two loud ones at most, and an unknown one becomes a fade.
    expect(script.scenes.map((scene) => scene.transition)).toEqual(['none', 'zoom', 'glitch', 'fade', 'fade', 'slideUp'])
    expect(script.caption).toContain(story.url)
    expect(reelIssues(script, story, 'id')).toEqual([])
    expect(() => parseReelAnswer('maaf, tidak bisa', story, 'id')).toThrow()
  })

  it('keeps a sad story quiet and free of made-up pictures, whatever the model says', () => {
    const script = parseReelAnswer(answer(), { ...story, title: 'Banjir merendam kebun kopi' }, 'id')
    expect(script.sensitive).toBe(true)
    expect(new Set(script.scenes.map((scene) => scene.transition))).toEqual(new Set(['none', 'fade']))
    expect(script.scenes.map((scene) => scene.picture)).not.toContain('gambar_ai')
    expect(new Set(script.scenes.map((scene) => scene.motion))).toEqual(new Set(['zoomIn']))
  })

  it('draws for a fraud, never for a death, whatever words the story is told in', () => {
    const told = (title: string, sensitif = false) => {
      const { crime, mayDraw, scenes } = parseReelAnswer(JSON.stringify({ ...JSON.parse(answer()), sensitif }), { ...story, title }, 'id')
      return [crime, mayDraw, scenes[4].picture]
    }
    expect(told('Penipuan QRIS palsu di pasar', true)).toEqual([true, true, 'gambar_ai'])
    expect(told('Pedagang ditipu pembeli')).toEqual([true, true, 'gambar_ai'])
    expect(told('Pencuri tewas dikeroyok')).toEqual([true, false, 'commons_foto'])
    expect(told('Harga kopi naik')).toEqual([false, true, 'gambar_ai'])
  })

  it('writes the labels and turns down hype in the language of the reel', () => {
    expect([reelSourceLabel(story, 'mixed'), reelSourceLabel({ ...story, date: '15 December 2026' }, 'en')]).toEqual(['Sumber: Berita Uji · 15 Desember 2026', 'Source: Berita Uji · 15 December 2026'])
    const script = parseReelAnswer(answer(), story, 'en')
    const hyped = { ...script, scenes: script.scenes.map((scene, index) => (index === 1 ? { ...scene, voice: 'You won’t believe the best price', say: 'You won’t believe the best price' } : scene)) }
    const about = (language: 'id' | 'en') => reelIssues(hyped, story, language).join(' ')
    expect(about('en')).toContain("you won't believe")
    expect(about('id')).not.toContain("you won't believe")
  })

  it('ends on something the viewer can use, never on what the news leaves out or on the source', async () => {
    const script = parseReelAnswer(answer(), story, 'id')
    const ending = (say: string, onScreen = '', sensitive = false) => ({ ...script, sensitive, scenes: [...script.scenes.slice(0, -1), { ...script.scenes[5], say, voice: say, onScreen }] })
    const closing = (...given: Parameters<typeof ending>) => closeReel(ending(...given), 'id').scenes[5]
    const about = (say: string) => reelIssues(ending(say), story, 'id').filter((issue) => issue.startsWith('Adegan penutup')).length
    // The end of the QRIS reel of 27 December: nothing to take home, then the source read out without a subtitle.
    expect(about('Beritanya belum menyebut jumlah korban. Sumber: Berita Uji.')).toBe(3)
    expect(closing('Beritanya belum menyebut jumlah korban. Sumber: Berita Uji.', 'Jumlah korban belum disebut', true)).toMatchObject({ voice: 'Tunggu keterangan resmi sebelum membagikan kabar ini.', onScreen: '' })
    expect(closing('Harganya naik. Sumber: Berita Uji.').voice).toBe('Harganya naik. Menurutmu bagaimana?')
    expect(closing('Cek nama {QRIS|kris} sebelum bayar. Penyebabnya belum diketahui.', 'Cek dulu')).toMatchObject({ say: 'Cek nama {QRIS|kris} sebelum bayar.', voice: 'Cek nama QRIS sebelum bayar.', onScreen: 'Cek dulu' })
    for (const good of ['Kedaimu ikut naik?', 'Jadi, modal kedai kecil ikut membesar.', 'Catat tanggalnya sebelum pesan.', 'Kalau namanya tidak cocok, jangan bayar.', 'Kalau perangkatmu panas atau berasap, lapor awak kabin.']) {
      expect([about(good), closing(good).voice]).toEqual([0, good])
    }
    expect(closeReel(ending("The report hasn't said when prices drop."), 'en').scenes[5].voice).toBe('What do you think?')
    // Kept to the end, whatever the model answers three times.
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(answer().replace('Kedaimu ikut naik?', 'Penyebabnya belum disebut.'))
    expect((await writeReelScript(story, null, 'id', 'Ardi', signal)).scenes[5].voice).toBe('Menurut Berita Uji, kedai kecil mulai menaikkan harga. Menurutmu bagaimana?')
  })

  it('never puts the same title on two scenes, whatever the model answers', async () => {
    const twins = answer().replace('Harga baru', '12,5%').replace('Kedai kecil', '12,5%!')
    expect(reelIssues(parseReelAnswer(twins, story, 'id'), story, 'id')).toEqual([expect.stringContaining('Adegan 5: teks_layar "12,5%" sudah dipakai')])
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(twins)
    const { scenes } = await writeReelScript(story, null, 'id', 'Ardi', signal)
    expect(writerCompletion).toHaveBeenCalledTimes(3)
    expect(scenes.map((scene) => scene.onScreen)).toEqual(['Kopi makin mahal', 'Modal naik', 'Biji kopi', '12,5%!', '', 'Naik di kedai'])
  })

  it('uses the best answer when only the style is off, and never reads out another number', async () => {
    const wrong = answer().replaceAll('dua belas koma lima persen', 'dua puluh persen')
    vi.mocked(writerCompletion).mockReset().mockResolvedValue(wrong)
    const script = await writeReelScript(story, null, 'id', 'Ardi', signal)
    expect(writerCompletion).toHaveBeenCalledTimes(3)
    expect(script.scenes[1]).toMatchObject({ voice: shown, say: shown })
  })

  it('sends an invented number back twice, then refuses', async () => {
    vi.mocked(writerCompletion).mockReset().mockResolvedValueOnce(answer('sampai 40 persen')).mockResolvedValueOnce(answer())
    expect((await writeReelScript(story, null, 'id', 'Ardi', signal)).scenes).toHaveLength(6)
    expect(JSON.stringify(vi.mocked(writerCompletion).mock.calls[1][0])).toContain('tidak ada di berita, hapus')

    vi.mocked(writerCompletion).mockReset().mockResolvedValue(answer('sampai 40 persen'))
    await expect(writeReelScript(story, null, 'id', 'Ardi', signal)).rejects.toMatchObject({ code: 'script' })
    expect(writerCompletion).toHaveBeenCalledTimes(3)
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

  it('knows which of two things in one sentence each picture shows', () => {
    const answer = { gambar: [], adegan: [{ benda: ['Android', 'iOS'], gambar: [{ no: 1, cocok: 9, benda: ['android'] }, { no: 2, cocok: 8, benda: ['iOS ', 'Android'] }, { no: 3, cocok: 7, umum: true }] }, { benda: ['ponsel'], gambar: [{ no: 1, cocok: 9, benda: ['ponsel'] }] }] }
    const picks = parseReelPicks(JSON.stringify(answer), 3, 3)
    expect(picks.things).toEqual([2, 0, 0])
    expect(picks.scenes.map((list) => list.map(({ index, shows }) => [index, shows]))).toEqual([[[0, [0]], [1, [1, 0]], [2, []]], [[0, []]], []])
  })
})

describe('uprightPart', () => {
  it('follows the focus and stays inside the picture', () => {
    expect(uprightPart(1600, 900, { x: 0.5, y: 0.5 })).toEqual({ left: 547, top: 0, width: 506, height: 900 })
    expect(uprightPart(1600, 900, { x: 1, y: 0 })).toEqual({ left: 1094, top: 0, width: 506, height: 900 })
    expect(uprightPart(900, 2000, { x: 0.5, y: 0 })).toEqual({ left: 0, top: 0, width: 900, height: 1600 })
  })
})

describe('reel document', () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const visual = (n: number, kind: 'image' | 'video' = 'image') => ({ assetId: id(n), kind, durationMs: kind === 'video' ? 4000 : 0, whole: false, focus: { x: 0.5, y: 0.4 }, credit: `Foto ${n} / CC BY`, sourceUrl: 'https://commons.test/x' })
  const part = (n: number, durationMs: number, shots: ReelVisual[] = [visual(n * 10)], card = false): ReelPart => ({
    scene: { voice: shown, say: line, onScreen: `Adegan ${n}`, motion: 'panUp', transition: 'slideUp' }, voice: { assetId: id(n), durationMs, words: [{ text: 'Harga', startMs: 0, endMs: 300 }, { text: 'naik', startMs: 300, endMs: durationMs }] }, visuals: { card, shots },
  })
  const parts = [part(1, 3000), part(2, 6000, [visual(20, 'video'), visual(21)]), part(3, 4000, [visual(10)], true)]
  const doc = buildReelDoc(parts, { voiceName: 'Ardi', ratePct: 0, calm: false, source: 'Sumber: Berita Uji' })

  it('starts every scene exactly when its voice does, whatever the transitions take', () => {
    const spans = clipSpans(doc)
    const firstClips = doc.audio.map((item) => spans.find(({ clip }) => clip.id === item.voice?.clipId)!)
    expect(firstClips.map((span) => span.startMs)).toEqual(doc.audio.map((item) => item.startMs))
    expect(doc.audio.map((item) => item.startMs)).toEqual([0, 3250, 9500])
    expect(docDurationMs(doc)).toBe(9500 + 4000 + 900)
    expect(doc.captions.words[2]).toEqual({ text: 'Harga', startMs: 3250, endMs: 3550 })
  })

  it('keeps picture and voice together when a scene comes in without a transition', () => {
    const cut = part(2, 3000)
    const made = buildReelDoc([part(1, 3000), { ...cut, scene: { ...cut.scene, transition: 'none' } }, part(3, 3000)], { voiceName: 'Ardi', ratePct: 0, calm: false, source: '' })
    const spans = clipSpans(made)
    expect(made.audio.map((item) => spans.find(({ clip }) => clip.id === item.voice?.clipId)!.startMs)).toEqual(made.audio.map((item) => item.startMs))
    expect(docDurationMs(made)).toBe(6500 + 3000 + 900)
  })

  it('is a document the editor accepts, with every file and a picture behind the card', () => {
    expect(parseVideoDoc(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
    expect(new Set(docAssetIds(doc))).toEqual(new Set([id(1), id(2), id(3), id(10), id(20), id(21)]))
    expect(doc.clips.at(-1)).toMatchObject({ media: { kind: 'image', assetId: id(10) }, look: { blur: 60 } })
    // Without any picture at all: a gradient, never one flat colour.
    expect(buildReelDoc([part(1, 3000, [], true)], { voiceName: 'Ardi', ratePct: 0, calm: false, source: '' }).clips[0].media).toMatchObject({ kind: 'color', to: expect.any(String) })
    expect(doc.texts.map((item) => item.text)).toContain('Sumber: Berita Uji')
    expect(doc.audio[0].voice).toMatchObject({ text: shown, say: line })
    expect(doc.clips[0]).toMatchObject({ motion: 'panUp', transition: { kind: 'none' } })
    expect(doc.clips[1].transition.kind).toBe('slideUp')
  })

  it('never holds one picture for a whole long scene: it comes back from closer by', () => {
    const { clips } = buildReelDoc([part(1, 8000, [{ ...visual(1), whole: true }]), part(2, 8000, [visual(2, 'video')]), part(3, 3000)], { voiceName: 'Ardi', ratePct: 0, calm: false, source: '' })
    expect(clips.map((clip) => [clip.media.kind, clip.durationMs, clip.fit])).toEqual([['image', 4125, 'blur'], ['image', 4525, 'cover'], ['video', 8650, 'cover'], ['image', 3900, 'cover']])
    expect(clips[1].zoom).toBeGreaterThan(clips[0].zoom)
    // Two pictures for two things take turns, however short the sentence.
    expect(buildReelDoc([part(1, 2750, [visual(1), visual(2)])], { voiceName: 'Ardi', ratePct: 0, calm: false, source: '' }).clips.map((clip) => clip.durationMs)).toEqual([1825, 1825])
  })

  it('moves the picture behind a card, however still the script wants it', () => {
    const still = { ...part(1, 4000, [visual(1)], true), scene: { ...parts[0].scene, motion: 'none' as const } }
    expect(buildReelDoc([still], { voiceName: 'Ardi', ratePct: 0, calm: true, source: '' }).clips[0].motion).not.toBe('none')
  })

  it('names the source once on the last screen', () => {
    const label = 'Sumber: detikInet · 26 Desember 2026'
    const last = part(1, 4000)
    const end = buildReelDoc([part(2, 3000), { ...last, scene: { ...last.scene, onScreen: 'Sumber: detikInet' } }], { voiceName: 'Ardi', ratePct: 0, calm: false, source: label })
    expect(end.texts.map((item) => item.text).filter((text) => text.includes('Sumber'))).toEqual([label])
  })

  it('slows a short film down to half speed at most, and brings a sensitive story\'s words in quietly', () => {
    expect([fillSpeed(5000, 4000), fillSpeed(3000, 4000), fillSpeed(1000, 4000)]).toEqual([1, 0.75, null])
    const calm = buildReelDoc(parts, { voiceName: 'Gadis', ratePct: 0, calm: true, source: '' })
    expect(new Set(calm.texts.filter((item) => item.text.startsWith('Adegan')).map((item) => item.enter))).toEqual(new Set(['fade']))
    // Without a picture left, a dark ground rather than a bright one.
    expect(buildReelDoc([part(1, 3000, [])], { voiceName: 'Gadis', ratePct: 0, calm: true, source: '' }).clips[0].media).toMatchObject({ kind: 'color', color: '#1c1f2a' })
  })
  it('puts quiet music under the voice for the whole reel, and none without a track', () => {
    const music = buildReelDoc(parts, { voiceName: 'Ardi', ratePct: 0, calm: false, source: '', music: { assetId: id(90), durationMs: 8000 } }).audio.filter((item) => item.role === 'music')
    expect(music.map((item) => [item.startMs, item.durationMs, item.fadeInMs, item.fadeOutMs])).toEqual([[0, 8000, 800, 150], [8000, 6400, 150, 1500]])
    expect(music.every((item) => item.duck && item.volume <= 0.35)).toBe(true)
    expect(doc.audio.some((item) => item.role === 'music')).toBe(false)
  })

  it('does not repeat a card\'s number in the subtitles, and hangs titles clear of the credit', () => {
    const words = ['Harga', 'naik', 'jadi', 'Rp25.000', 'per', 'kilo,', 'pekan', 'ini.'].map((text, i) => ({ text, startMs: i * 300, endMs: i * 300 + 300 }))
    expect(withoutTitle(words.slice(0, 6), 'Rp25.000 per kilo').map((word) => word.text)).toEqual(['Harga', 'naik', 'jadi'])
    // Never a hole in the middle of the sentence.
    expect(withoutTitle(words, 'Rp25.000 per kilo')).toEqual(words)
    expect(withoutTitle(words, 'Harga naik')).toEqual(words)
    const long = buildReelDoc([part(1, 3000), { ...part(2, 3000), scene: { ...parts[0].scene, onScreen: 'Judul panjang yang butuh beberapa baris di layar' } }], { voiceName: 'Ardi', ratePct: 0, calm: false, source: 'Sumber: Berita Uji' })
    const box = (text: string) => { const item = long.texts.find((one) => one.text.startsWith(text))!; const half = textHeight(item, '9:16') / 2; return [item.transform.y - half, item.transform.y + half] }
    expect(box('Foto 10')[1]).toBeLessThan(box('Adegan 1')[0])
    expect(box('Foto 20')[1]).toBeLessThan(box('Judul')[0])
    expect(box('Judul')[1]).toBeLessThan(box('Sumber')[0])
  })

  it('allows one card, three on a sad story, never side by side or first', () => {
    const scenes = Array.from({ length: 8 }, () => ({ picture: 'kartu_teks' as const, onScreen: 'Naik 12,5 persen' }))
    expect(cardScenes(scenes, false)).toEqual([false, true, false, false, false, false, false, false])
    expect(cardScenes(scenes, true)).toEqual([false, true, false, true, false, true, false, false])
  })

  it('fills an empty scene with the news photo or a drawing, never a third time and never side by side', () => {
    const [photo, a, b] = [visual(1), visual(2), visual(3)]
    const ask = { photo, mayDraw: true, drawFirst: false }
    expect(nextFill([[a], [b], [], [b]], 2, ask)).toMatchObject({ assetId: id(1), again: 0 })
    expect(nextFill([[photo], [a], [], [b]], 2, ask)).toMatchObject({ assetId: id(1), again: 1 })
    expect(nextFill([[photo], [photo], [], [a]], 2, ask)).toBe('draw')
    expect(nextFill([[photo], [a], [photo], [b], [], [a]], 4, { ...ask, mayDraw: false })).toBeNull()
    expect(nextFill([[photo], [a], [], [b]], 2, { ...ask, drawFirst: true })).toBe('draw')
    // The end goes back to the opening.
    expect(nextFill([[a], [photo], [b], []], 3, ask)).toMatchObject({ assetId: id(2), again: 1 })
    expect(behindWords([[a], [b], [photo], [a], [b], []], 5, 3000)).toMatchObject({ assetId: id(1), again: 1 })
    expect(behindWords([[a], [], [a], [b], [b], [photo]], 1, 3000)).toMatchObject({ assetId: id(1), again: 1 })
    expect(behindWords([[a], [], [b]], 1, 3000)).toBeNull()
    // The same picture again is never the same crop.
    const twice = buildReelDoc([part(1, 3000, [photo]), part(2, 3000, [{ ...photo, again: 1 }])], { voiceName: 'Ardi', ratePct: 0, calm: false, source: '' })
    expect(twice.clips[1].zoom).toBeGreaterThan(twice.clips[0].zoom)
    expect(twice.clips[1].focus).toEqual(twice.clips[0].focus)
  })
})
