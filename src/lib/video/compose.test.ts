import { describe, expect, it } from 'vitest'
import { creditLines, cutByLimit, evenWords, followMusic, insertClip, insertMusic, insertOverlay, insertVoice, placeTranscript, playedPart, replaceFile, replaceVoice, rewriteLine, startWith, stockCredit, captionLines, withCutout, withoutCutout } from './compose'
import { emptyDoc, newAudio, newClip, newText, shortCredit, textHeight } from './defaults'
import { showClipAt } from './engine/arrange'
import { redo, startHistory, step, undo } from './history'
import type { VideoDoc } from './doc'
import type { VideoMedia } from './options'
import { CAPTION_PRESETS, TEXT_PRESETS, TRANSITION_PACKS } from './presets'
import { clipSpans, docEndMs } from './timeline'
import { parseVideoDoc } from './validate'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const file = (values: Partial<VideoMedia> = {}): VideoMedia => ({
  id: id(1), kind: 'image', status: 'ready', origin: 'upload', title: '', url: 'x', posterUrl: null, durationMs: 0, width: 1080, height: 1920,
  hasAudio: false, waveform: [], credit: '', sourceUrl: '', error: null, ...values,
})
const words = (text: string, from = 0) => text.split(' ').map((word, i) => ({ text: word, startMs: from + i * 400, endMs: from + i * 400 + 350 }))

it('starts a video with one file in its own shape', () => {
  const wide = startWith(file({ kind: 'video', durationMs: 8000, width: 1280, height: 720, hasAudio: true }))
  expect([wide.ratio, wide.clips.length, wide.clips[0].durationMs]).toEqual(['16:9', 1, 8000])
  expect(startWith(file({ width: 3000, height: 3000 })).ratio).toBe('1:1')
  // Without a known size.
  expect(startWith(file({ width: 0, height: 0 })).ratio).toBe('9:16')
  const song = startWith(file({ kind: 'audio', durationMs: 30_000, width: 0, height: 0 }))
  expect([song.clips.length, song.audio.length, song.audio[0].durationMs]).toEqual([0, 1, 30_000])
  for (const doc of [wide, song]) expect(parseVideoDoc(doc)).toEqual(doc)
})

describe('subtitles from a file', () => {
  it('stand where the clip plays, at its speed, in place of what stood there', () => {
    const film = newClip({ kind: 'video', assetId: id(1), trimStartMs: 1000, speed: 2, volume: 1 }, 2000)
    const start = { ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 3000), film] }
    const doc = { ...start, captions: { ...start.captions, on: false, words: [...words('awal'), ...words('lama', 3500)] } }
    expect(playedPart(doc, film.id)).toEqual({ assetId: id(1), startMs: 3000, durationMs: 2000, fromMs: 1000, speed: 2 })
    // Heard in the file: one word before the part, two in it, one after.
    const heard = [{ text: 'sebelum', startMs: 0, endMs: 500 }, { text: 'satu', startMs: 900, endMs: 1500 }, { text: 'dua', startMs: 3000, endMs: 3400 }, { text: 'sesudah', startMs: 6000, endMs: 6500 }]
    const placed = placeTranscript(doc, film.id, heard).captions
    expect(placed.on).toBe(true)
    expect(placed.words).toEqual([...words('awal'), { text: 'satu', startMs: 3000, endMs: 3250 }, { text: 'dua', startMs: 4000, endMs: 4200 }])
    expect(placeTranscript(doc, doc.clips[0].id, heard)).toBe(doc)
  })
})

describe('adding files', () => {
  it('puts a clip behind the one under the playhead and moves what follows', () => {
    const start = { ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 2000), newClip({ kind: 'color', color: '#222222' }, 2000)], texts: [newText('nanti', 2500, 1000)] }
    const added = insertClip(start, file({ credit: 'Foto: A / CC BY 4.0', sourceUrl: 'https://x.test/a' }), 500)!
    expect(added.doc.clips.map((clip) => clip.durationMs)).toEqual([2000, 3000, 2000])
    expect(added.doc.clips[1].id).toBe(added.id)
    expect(added.doc.texts.map((item) => [item.text, item.startMs])).toEqual([['nanti', 5500], ['Foto: A / CC BY 4.0', 2000]])
    expect(creditLines(added.doc)).toEqual(['Foto: A / CC BY 4.0 https://x.test/a'])
    expect(parseVideoDoc(added.doc)).toEqual(added.doc)
    // Dropped on the timeline: at the nearest cut, so also in front of the first clip.
    expect([500, 1500, 9000].map((at) => insertClip(start, file(), at, true)!).map(({ doc, id: added }) => doc.clips.findIndex((clip) => clip.id === added))).toEqual([0, 1, 2])
  })

  it('keeps the order files were added in, also with a transition between them', () => {
    let doc = { ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 2000), newClip({ kind: 'color', color: '#222222' }, 2000)] }
    const last = doc.clips[1].id
    const ids: string[] = []
    let at = 0
    for (let round = 0; round < 3; round += 1) {
      const added = insertClip(doc, file(), at)!
      ids.push(added.id)
      doc = { ...added.doc, clips: added.doc.clips.map((clip) => ({ ...clip, transition: { kind: 'fade' as const, durationMs: 500 } })) }
      // What the editor does after adding: the playhead goes to the new clip.
      at = showClipAt(doc, added.id, -1)!
    }
    expect(doc.clips.map((clip) => clip.id)).toEqual([doc.clips[0].id, ...ids, last])
  })

  it('refuses a clip when the video is full, and keeps an overlay in its own shape', () => {
    expect(insertClip({ ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 180_000)] }, file(), 0)).toBeNull()
    const { doc } = insertOverlay(emptyDoc(), file({ width: 1000, height: 1000 }), 200)
    expect(doc.overlays[0].height).toBeCloseTo((0.5 * 1080) / 1920)
  })

  it('takes in the whole of an own film, and six seconds of a stock one', () => {
    const film = (values: Partial<VideoMedia>) => file({ kind: 'video', durationMs: 61_000, hasAudio: true, ...values })
    const own = ['upload', 'record', 'link', 'ai'] as const
    for (const origin of own) {
      const { doc } = insertClip(emptyDoc(), film({ origin }), 0)!
      expect([origin, doc.clips[0].durationMs, insertOverlay(emptyDoc(), film({ origin }), 0).doc.overlays[0].durationMs]).toEqual([origin, 61_000, 61_000])
      expect(cutByLimit(film({ origin }), 61_000)).toBe(false)
    }
    for (const origin of ['commons', 'pexels', 'pixabay'] as const) {
      expect([insertClip(emptyDoc(), film({ origin }), 0)!.doc.clips[0].durationMs, insertOverlay(emptyDoc(), film({ origin }), 0).doc.overlays[0].durationMs]).toEqual([6000, 6000])
      expect(cutByLimit(film({ origin }), 6000)).toBe(false)
    }
    // No room for the end: as much as fits, and the editor says so.
    const start = { ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 140_000)] }
    const { doc } = insertClip(start, film({}), 0)!
    expect([doc.clips[1].durationMs, cutByLimit(film({}), doc.clips[1].durationMs)]).toEqual([40_000, true])
    expect(insertOverlay(start, film({}), 150_000).doc.overlays[0].durationMs).toBe(30_000)
  })

  it('keeps the video within its limit when a voice behind a long film moves along', () => {
    const start = {
      ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 3000), newClip({ kind: 'color', color: '#222222' }, 3000)],
      audio: [newAudio('voice', id(2), 3000, 20_000)],
    }
    const spoken = { ...start, captions: { ...start.captions, words: words('dua kata', 3000) } }
    const long = file({ kind: 'video', durationMs: 300_000, hasAudio: true })
    const { doc } = insertClip(spoken, long, 0)!
    // 3 seconds in front, the film, then the 20 seconds of voice that belong to the second clip.
    expect([doc.clips[1].durationMs, docEndMs(doc)]).toEqual([157_000, 180_000])
    expect([doc.audio[0].startMs, doc.captions.words[0].startMs]).toEqual([160_000, 160_000])
    expect(parseVideoDoc(doc)).toEqual(doc)
    // A voice the pictures are put under stays where it is, so it takes no room from them.
    const spokenFirst = { ...emptyDoc(), audio: [newAudio('voice', id(2), 0, 80_000)] }
    const under = insertClip(spokenFirst, long, 0)!.doc
    expect([under.clips[0].durationMs, under.audio[0]]).toEqual([180_000, spokenFirst.audio[0]])
  })

  it('puts what is said after the sixth second of an own film in the subtitles, and keeps the length when it is replaced', () => {
    const film = file({ kind: 'video', durationMs: 60_000, hasAudio: true })
    const { doc, id: clipId } = insertClip(emptyDoc(), film, 0)!
    const heard = placeTranscript(doc, clipId, words('di akhir', 50_000))
    expect(heard.captions.words.map((word) => word.startMs)).toEqual([50_000, 50_400])
    const other = replaceFile(heard, clipId, { ...film, id: id(2) }, '')
    expect(other.clips[0]).toMatchObject({ durationMs: 60_000, media: { assetId: id(2), trimStartMs: 0 } })
    expect(other.captions).toEqual(heard.captions)
  })

  it('swaps the credit on screen with the picture, also on one half of a cut clip', () => {
    const half = (name: string) => ({ ...newClip({ kind: 'image', assetId: id(1) }, 3000, { credit: 'Ilustrasi AI' }), id: name })
    const doc = { ...emptyDoc(), clips: [half('a'), half('b')], texts: [newText('Ilustrasi AI', 0, 6000), newText('Judul', 0, 6000)] }
    const next = replaceFile(doc, 'b', file({ credit: 'Foto: Ani / CC BY 4.0' }), 'Ilustrasi AI')
    expect(next.clips.map((clip) => clip.credit)).toEqual(['Ilustrasi AI', 'Foto: Ani / CC BY 4.0'])
    expect(next.texts.map(({ text, startMs, durationMs }) => [text, startMs, durationMs])).toEqual([['Ilustrasi AI', 0, 3000], ['Judul', 0, 6000], ['Foto: Ani / CC BY 4.0', 3000, 3000]])
    expect(replaceFile(doc, 'a', file(), 'Ilustrasi AI').texts.map(({ text, startMs }) => [text, startMs])).toEqual([['Ilustrasi AI', 3000], ['Judul', 0]])
  })

  it('keeps the credit of the film behind a frame when the photo in it is swapped', () => {
    const framed = { ...newClip({ kind: 'image', assetId: id(1) }, 3000, { credit: 'Foto: Lama\nVideo: B / CC0', sourceUrl: 'https://x.test/a', frame: { color: '#101010', to: '#101010', accent: '#ffffff', aspect: 1.5, top: 0.3, plain: true, film: { kind: 'video', assetId: id(9), trimStartMs: 0, speed: 1, volume: 0 } } }), id: 'a' }
    const doc = { ...emptyDoc(), clips: [framed], texts: [newText('Foto: Lama\nVideo: B / CC0', 0, 3000)] }
    expect(creditLines(doc)).toEqual(['Foto: Lama https://x.test/a'])
    const next = replaceFile(doc, 'a', file({ credit: 'Foto: Ani / CC BY 4.0' }), framed.credit)
    expect(next.clips[0].credit).toBe('Foto: Ani / CC BY 4.0\nVideo: B / CC0')
    expect(next.texts.map((item) => item.text)).toEqual(['Foto: Ani / CC BY 4.0\nVideo: B / CC0'])
  })

  it('keeps saying that a stock photo is an illustration', () => {
    const doc = (...credits: string[]): VideoDoc => ({ ...emptyDoc(), clips: credits.map((credit) => newClip({ kind: 'color', color: '#111111' }, 3000, { credit })) })
    const stock = file({ origin: 'pexels', credit: 'Foto: Ani / Pexels License' })
    const credit = (of: VideoDoc, from = stock) => stockCredit(of, from, 'Ilustrasi.').credit
    expect(credit(doc('Ilustrasi AI', 'Foto: Budi / CC BY 4.0'))).toBe('Ilustrasi. Foto: Ani / Pexels License')
    expect(credit(doc('Illustration. Photo: Budi / CC BY 4.0'))).toBe('Illustration. Photo: Ani / Pexels License')
    expect(credit(doc('Ilustrasi. Foto: A / B', 'Ilustrasi, bukan foto kejadian. Foto: A / B'))).toBe('Ilustrasi, bukan foto kejadian. Foto: Ani / Pexels License')
    expect(credit(doc(), { ...stock, credit: 'Ilustrasi. Foto: Ani / Pexels License' })).toBe('Ilustrasi. Foto: Ani / Pexels License')
    expect(credit(doc(), file({ origin: 'upload', credit: 'Foto: Ani' }))).toBe('Foto: Ani')
  })
})

describe('voice lines', () => {
  const clips = [newClip({ kind: 'color', color: '#111111' }, 2250), newClip({ kind: 'color', color: '#222222' }, 3000)]
  const base = {
    ...emptyDoc(), clips,
    audio: [
      newAudio('voice', id(2), 0, 2000, { voice: { name: 'v', text: 'satu dua tiga', ratePct: 0, clipId: clips[0].id } }),
      newAudio('voice', id(3), 2250, 2000, { voice: { name: 'v', text: 'empat lima', ratePct: 0, clipId: clips[1].id } }),
    ],
    texts: [newText('awal', 0, 2250), newText('akhir', 2250, 3000)],
  }
  const doc = { ...base, captions: { ...base.captions, words: [...words('satu dua tiga'), ...words('empat lima', 2250)] } }

  it.each([[3000, 1000], [1200, -800]])('a line of %i ms moves the scenes after it by %i ms', (durationMs, by) => {
    const next = replaceVoice(doc, doc.audio[0].id, { assetId: id(9), durationMs, words: words('baru') }, { text: 'baru', name: 'v2', ratePct: 5 })
    expect(clipSpans(next).map((span) => span.startMs)).toEqual([0, 2250 + by])
    expect(next.audio.map((item) => [item.assetId, item.startMs, item.durationMs])).toEqual([[id(9), 0, durationMs], [id(3), 2250 + by, 2000]])
    expect(next.audio[0].voice).toEqual({ text: 'baru', name: 'v2', ratePct: 5, clipId: clips[0].id })
    expect(next.captions.words.map((word) => [word.text, word.startMs])).toEqual([['baru', 0], ['empat', 2250 + by], ['lima', 2650 + by]])
    expect(next.texts.map((item) => [item.startMs, item.durationMs])).toEqual([[0, 2250 + by], [2250 + by, 3000]])
  })

  it('gives a waiting scene its voice: the clip grows with it and the sentence goes', () => {
    const waiting = { ...base, audio: [base.audio[1]], clips: [{ ...clips[0], line: 'satu dua tiga' }, clips[1]] }
    const { doc: next } = insertVoice(waiting, { assetId: id(9), durationMs: 3000, words: words('satu dua') }, { name: 'v', text: 'satu dua', ratePct: 0, clipId: clips[0].id }, 5000)
    expect(next.clips.map((clip) => [clip.durationMs, clip.line])).toEqual([[3000, undefined], [3000, undefined]])
    expect(next.audio.map((item) => [item.assetId, item.startMs])).toEqual([[id(3), 3000], [id(9), 0]])
    expect(next.captions.words[0].startMs).toBe(0)
  })

  it('shows the new line in the subtitles where two voices speak at once', () => {
    const say = (doc: VideoDoc, n: number, text: string, atMs: number, subtitles = true) =>
      insertVoice(doc, { assetId: id(n), durationMs: 900, words: subtitles ? words(text) : [] }, { name: 'v', text, ratePct: 0, clipId: null }, atMs).doc
    const first = say(say(emptyDoc(), 4, 'halo semua', 0), 5, 'apa kabar', 900)
    const read = (doc: VideoDoc) => doc.captions.words.map((word) => word.text).join(' ')
    expect(read(say(first, 6, 'ada promo', 0))).toBe('ada promo apa kabar')
    expect(read(say(first, 6, 'ada promo', 0, false))).toBe('halo semua apa kabar')
  })

  it('adds a line at the playhead and rewrites a subtitle', () => {
    const { doc: next } = insertVoice(emptyDoc(), { assetId: id(4), durationMs: 900, words: words('halo semua') }, { name: 'v', text: 'halo semua', ratePct: 0, clipId: null }, 1000)
    expect(captionLines(next)[0].words.map((word) => word.startMs)).toEqual([1000, 1400])
    const edited = rewriteLine(next, captionLines(next)[0].words, 'halo kawan semua')
    expect(edited.captions.words.map((word) => word.text)).toEqual(['halo', 'kawan', 'semua'])
    expect(rewriteLine(next, captionLines(next)[0].words, '  ').captions.words).toEqual([])
  })
})

describe('a song from the panel', () => {
  const song = (n: number, durationMs: number) => ({ assetId: id(n), durationMs })
  const played = (doc: ReturnType<typeof emptyDoc>) => doc.audio.map((item) => [item.assetId, item.startMs, item.durationMs, item.fadeInMs, item.fadeOutMs])
  const film = { ...emptyDoc(), clips: [newClip({ kind: 'color', color: '#111111' }, 10_000)] }

  it('starts again until the video ends, fades out there, and makes room for another', () => {
    const doc = insertMusic(film, song(1, 4000)).doc
    expect(played(doc)).toEqual([[id(1), 0, 4000, 800, 150], [id(1), 4000, 4000, 150, 150], [id(1), 8000, 2000, 150, 1500]])
    expect(parseVideoDoc(doc)).toEqual(doc)
    expect(played(insertMusic(doc, song(3, 60_000)).doc)).toEqual([[id(3), 0, 10_000, 800, 1500]])
  })
  it('follows a song that was made to stop earlier, and never plays on over one that is still heard', () => {
    const short = { ...film, audio: [newAudio('music', id(1), 0, 4000)] }
    expect(played(insertMusic(short, song(2, 60_000)).doc).map((item) => item.slice(0, 3))).toEqual([[id(1), 0, 4000], [id(2), 4000, 6000]])
    expect(insertMusic(insertMusic(film, song(1, 4000)).doc, song(3, 3000), 2000).doc.audio).toHaveLength(4)
  })
  it('chosen before the first clip, still reaches the end of a longer video', () => {
    const waiting = insertMusic(emptyDoc(), song(1, 4000)).doc
    const first = { ...waiting, clips: film.clips }
    expect(played(followMusic([waiting], first, () => 4000)).map((item) => item.slice(1, 3))).toEqual([[0, 4000], [4000, 4000], [8000, 2000]])
    const long = insertMusic(emptyDoc(), song(1, 60_000)).doc
    expect(followMusic([long], { ...long, clips: film.clips }, () => 60_000).audio).toEqual(long.audio)
  })
})

it('shares the length of a recording among its words', () => {
  const made = evenWords('satu dua tiga', 3000)
  expect(made.map((word) => word.text)).toEqual(['satu', 'dua', 'tiga'])
  expect([made[0].startMs, made[2].endMs]).toEqual([0, 3000])
})

it('undoes one drag as one step and forgets the redo after a new change', () => {
  let history = startHistory(0)
  for (const value of [1, 2, 3]) history = step(history, value, 'drag')
  history = step(history, 4)
  expect(undo(undo(history)).present).toBe(0)
  expect(redo(undo(history)).present).toBe(4)
  expect(step(undo(history), 9).future).toEqual([])
  // A drag after an undo is a step of its own.
  expect(undo(step(undo(history), 8, 'drag')).present).toBe(3)
})

it('ready-made looks pass the check of the server', () => {
  const doc = { ...emptyDoc(), texts: TEXT_PRESETS.map((preset) => newText(preset.sample.id, 0, 2000, { width: preset.width, style: preset.style, enter: preset.enter, exit: preset.exit })),
    clips: TRANSITION_PACKS.flatMap((pack) => pack.steps.map((transition) => newClip({ kind: 'color', color: '#111111' }, 2000, { transition }))) }
  expect(parseVideoDoc(doc)).toEqual(doc)
  for (const { look } of CAPTION_PRESETS) expect(parseVideoDoc({ ...doc, captions: { ...doc.captions, ...look } }).captions).toEqual({ ...doc.captions, ...look })
})

describe('music and the length of the video', () => {
  const photo = (ms: number) => newClip({ kind: 'image', assetId: id(1) }, ms)
  const song = (startMs: number, durationMs: number, fadeOutMs = 0) => newAudio('music', id(9), startMs, durationMs, { fadeInMs: startMs ? 0 : 800, fadeOutMs })
  const music = (doc: VideoDoc) => doc.audio.map((item) => [item.startMs, item.durationMs, item.fadeInMs, item.fadeOutMs])
  const start = { ...emptyDoc(), clips: [photo(8000)], audio: [song(0, 8000, 1500)] }
  const grown = (ms: number, doc: VideoDoc = start) => ({ ...doc, clips: [...doc.clips, photo(ms)] })
  const length = () => 10_000

  it('runs on, starts again after its end, and fades out at the new one', () => {
    expect(music(followMusic([start], grown(1000), length))).toEqual([[0, 9000, 800, 1500]])
    expect(music(followMusic([start], grown(7000), length))).toEqual([[0, 10_000, 800, 150], [10_000, 5000, 150, 1500]])
    expect(music(followMusic([start], { ...start, clips: [photo(3000)] }, length))).toEqual([[0, 3000, 800, 1500]])
  })
  it('drops a song that starts after the end, and follows a drag that always starts from the first document', () => {
    const long = followMusic([start], grown(7000), length)
    expect(music(followMusic([long, start], { ...long, clips: [photo(6000)] }, length))).toEqual([[0, 6000, 800, 1500]])
    expect(music(followMusic([long, start], grown(9000), length))).toEqual([[0, 10_000, 800, 150], [10_000, 7000, 150, 1500]])
  })
  it('leaves music alone that ended earlier, that was just changed, or when the length stays', () => {
    const short = { ...start, audio: [song(0, 5000)] }
    expect(music(followMusic([short], grown(4000, short), length))).toEqual(music(short))
    const other = { ...grown(4000), audio: [song(0, 4000)] }
    expect(followMusic([start], other, length)).toBe(other)
    const same = { ...start, clips: [photo(8000)] }
    expect(followMusic([start], same, length)).toBe(same)
  })
})

it('writes a long maker\'s name short on the picture and gives two pictures at once their own line', () => {
  expect(shortCredit('Ilustrasi. Foto: GT#4 - thank you for your support from Singapore / CC BY 2.0')).toBe('Ilustrasi. Foto: GT#4 / CC BY 2.0')
  expect(shortCredit('Video: Yayasan Dokumentasi Kota Bandung / CC0')).toBe('Video: Yayasan Dokumentasi… / CC0')
  expect(shortCredit('Foto: 彭嘉傑 & Google / CC BY 2.5')).toBe('Foto: 彭嘉傑 & Google / CC BY 2.5')
  expect(shortCredit('Foto: Jakub Hałun / CC BY 4.0')).toBe('Foto: Jakub Hałun / CC BY 4.0')
  expect([shortCredit('Ilustrasi AI'), shortCredit('Foto: detikFood')]).toEqual(['Ilustrasi AI', 'Foto: detikFood'])
  // A frame with film behind it: each maker on their own line.
  expect(shortCredit('Foto: detikcom\nIlustrasi. Video: Yayasan Dokumentasi Kota Bandung / CC0')).toBe('Foto: detikcom\nIlustrasi. Video: Yayasan Dokumentasi… / CC0')
  const long = 'Foto: GT#4 - thank you / CC BY 2.0'
  const clip = insertClip(emptyDoc(), file({ credit: long }), 0)!.doc
  expect([clip.clips[0].credit, clip.texts[0].text]).toEqual([long, 'Foto: GT#4 / CC BY 2.0'])
  const [first, second] = insertOverlay(clip, file({ credit: 'Foto: Ani / CC0' }), 500).doc.texts
  expect(Math.abs(first.transform.y - second.transform.y)).toBeGreaterThanOrEqual(textHeight(first, '9:16'))
  // Another file in its place takes the short line off again.
  expect(replaceFile(clip, clip.clips[0].id, file(), long).texts).toEqual([])
})

describe('a file without its background', () => {
  const key = { color: '#00ff00', similarity: 0.1, smooth: 0.3, spill: 0.8, shadow: 0 }
  const film = file({ kind: 'video', durationMs: 20_000, hasAudio: true })
  const cut = { ...film, id: id(2), durationMs: 6000, cut: { from: film.id, startMs: 4500, key } }
  const plain = () => {
    const doc = insertClip(emptyDoc(), film, 0)!.doc
    return { ...doc, clips: [{ ...doc.clips[0], id: 'a', durationMs: 5000, media: { ...doc.clips[0].media, trimStartMs: 5000, volume: 0.4 } as never }] }
  }

  it('takes the place of the film at the same moment, see-through, and gives it back', () => {
    const doc = plain()
    const done = withCutout(doc, 'a', cut)
    expect(done.clips[0]).toMatchObject({ media: { assetId: id(2), trimStartMs: 500, volume: 0.4 }, effects: { key }, durationMs: 5000 })
    expect(parseVideoDoc(done)).toEqual(done)
    expect(withoutCutout(done, 'a', cut).clips[0]).toEqual({ ...doc.clips[0], effects: undefined })
  })

  it('has no blurred bands of itself behind it, and gets them back with its background', () => {
    const photo = file({ id: id(4) })
    for (const [whole, without] of [[film, cut], [photo, { ...photo, id: id(5), cut: { from: photo.id, startMs: 0, key: null } }]]) {
      const doc = insertClip(emptyDoc(), whole, 0)!.doc
      const blurred = { ...doc, clips: [{ ...doc.clips[0], id: 'a', fit: 'blur' as const }] }
      const done = withCutout(blurred, 'a', without)
      expect(done.clips[0]).toMatchObject({ fit: 'contain', media: { assetId: without.id } })
      expect(withoutCutout(done, 'a', without).clips[0]).toMatchObject({ fit: 'blur', media: { assetId: whole.id } })
    }
  })

  it('finds its clip inside a component, and leaves one with another file alone', () => {
    const inside = { ...emptyDoc(), clips: [newClip({ kind: 'group', name: 'A', trimStartMs: 0, speed: 1, volume: 1, clips: plain().clips, overlays: [], texts: [], audio: [] }, 5000)] }
    expect(withCutout(inside, 'a', cut).clips[0].media).toMatchObject({ clips: [{ media: { assetId: id(2) } }] })
    const other = replaceFile(plain(), 'a', file({ id: id(3) }), '')
    expect(withCutout(other, 'a', cut)).toBe(other)
  })

  it('is see-through wherever it is put, until another file takes its place', () => {
    const layer = insertOverlay(plain(), cut, 0)!
    expect(layer.doc.overlays[0].effects).toEqual({ key })
    const put = replaceFile(plain(), 'a', cut, '')
    expect(put.clips[0].effects).toEqual({ key })
    expect(replaceFile(put, 'a', film, '', true).clips[0].effects).toBeUndefined()
  })
})
