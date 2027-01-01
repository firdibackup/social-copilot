import { describe, expect, it } from 'vitest'
import { framing, lastJson, parseReelReview, readDrawings, reviewFaults, sameThing, type Drawings } from './reel-drawings'

const plan = (kind: string, subject = kind) => ({ kind, subject })
const answer = (...adegan: object[]) => JSON.stringify({ adegan })

describe('the drawings of a reel', () => {
  it('knows the same thing under another name, and not every shared word is the same thing', () => {
    expect(sameThing(plan('ship', 'white passenger ship'), plan('ferry', 'Pelni ferry'))).toBe(true)
    expect(sameThing(plan('calendars', 'desk calendar'), plan('planner'))).toBe(true)
    expect(sameThing(plan('object', 'large ferry at the dock'), plan('ship'))).toBe(true)
    expect(sameThing(plan('ticket', 'ship ticket on a suitcase'), plan('ship'))).toBe(false)
    expect(sameThing(plan('ticket', 'ship ticket on a suitcase'), plan('suitcase'))).toBe(false)
    expect(sameThing(plan('sack', 'sack of coffee beans'), plan('cup', 'cup of coffee'))).toBe(false)
  })

  it('refuses a second ship, a view from abroad and an empty idea, each with a reason to act on', () => {
    const made: Drawings = new Map([[0, { subject: 'ship at sea', kind: 'ship', picture: 'x', distance: 'wide', angle: 'eye' }]])
    const { plans, issues } = readDrawings(answer(
      { no: 2, subject: 'white ferry', kind: 'ferry', picture: 'A ferry.' },
      { no: 3, subject: 'harbour gate', kind: 'gate', picture: 'A gate with Mount Fuji.' },
      { no: 4, subject: 'old suitcase', kind: 'suitcase', picture: 'A suitcase on a bench.', distance: 'wide', angle: 'eye' },
    ), [1, 2, 3, 4], made, 'Penumpang Pelni naik')
    expect([...plans.keys()]).toEqual([3])
    expect(issues).toEqual([
      'Adegan 2: "white ferry" sama bendanya dengan "ship at sea" di adegan 1. Pilih benda lain.',
      'Adegan 3: Mount Fuji bukan dari tempat berita ini.', 'Adegan 5: belum ada.',
    ])
    expect(readDrawings(answer({ no: 1, subject: 'mountain', kind: 'mountain', picture: 'Mount Fuji.' }), [0], new Map(), 'Wisata Mount Fuji ditutup').issues).toEqual([])
  })

  it('takes another example of what a list is about, but not the same one twice, and only in a list', () => {
    const made: Drawings = new Map([[0, { subject: 'small red box bag', kind: 'bag', picture: 'x', distance: 'wide', angle: 'eye' }]])
    const rows = [{ no: 2, subject: 'large tan tote', kind: 'tote', picture: 'A tote.' }, { no: 3, subject: 'Small red box bags', kind: 'bag', picture: 'A bag.' }]
    const read = (pokok: string) => [...readDrawings(JSON.stringify({ pokok, adegan: rows }), [1, 2], made, '9 tas').plans.keys()]
    expect(read('handbag')).toEqual([1])
    expect(read('')).toEqual([])
    expect(read('ship')).toEqual([])
  })

  it('reads the corrected object of an answer that starts over', () => {
    expect(lastJson('{"adegan": [{"no": 4, "}": ""}]}\n\nWait, correcting the JSON formatting:\n\n{"adegan": [\n  {"no": 5}\n]}')).toEqual({ adegan: [{ no: 5 }] })
    expect(lastJson('{"a": 1')).toBeNull()
  })

  it('never draws money, a state emblem or a product the story names, also not as another word for it', () => {
    const rows = [
      { no: 1, subject: 'wallet', kind: 'wallet', picture: 'An open wallet full of rupiah banknotes.' },
      { no: 2, subject: 'office wall', kind: 'wall', picture: 'A wall with a golden Garuda coat of arms.' },
      { no: 3, subject: 'white electric suv', kind: 'suv', picture: 'A car on a wet road.' },
      { no: 4, subject: 'garage', kind: 'garage', picture: 'A BYD Seal parked inside.' },
      { no: 5, subject: 'charging plug', kind: 'plug', picture: 'A plug on a garage wall.' },
      { no: 6, subject: 'cash register', kind: 'register', picture: 'A register on a counter.' },
      { no: 7, subject: 'hands on a wheel', kind: 'hands', picture: 'Two hands steering plain white cars.' },
    ]
    const { plans, issues } = readDrawings(JSON.stringify({ produk: [{ nama: 'BYD Seal', jenis: 'car' }], adegan: rows }), [0, 1, 2, 3, 4, 5, 6], new Map(), 'BYD Seal')
    expect([...plans.keys()]).toEqual([2, 4, 5, 6])
    expect(issues).toEqual([
      'Adegan 1: rupiah, banknotes tidak boleh digambar. Pilih benda lain.', 'Adegan 2: garuda, coat of arms tidak boleh digambar. Pilih benda lain.',
'Adegan 4: BYD Seal barang bermerek, tidak boleh digambar. Gambar barang jenis itu tanpa merek kalau kalimatnya bicara umum, atau isi "lewati": true.',
    ])
  })

  it('never draws somebody real, and nobody face on', () => {
    const news = 'Gubernur DKI Jakarta Pramono Anung menegaskan kunjungan BTS ke Monas.'
    const read = (subject: string, picture: string) => readDrawings(answer({ no: 1, subject, kind: 'person', picture }), [0], new Map(), news).issues[0]
    expect(read('Jakarta governor', 'A man in a dark jacket seen from behind.')).toContain('governor orang sungguhan')
    expect(read('man speaking', 'Pramono Anung, a man in a dark shirt seen from behind.')).toContain('Pramono Anung orang sungguhan')
    expect(read('man speaking', 'A man in a dark shirt, speaking into a microphone.')).toContain('hanya boleh dari belakang')
    expect(read('waiting passengers', 'Passengers in a Jakarta station seen from behind.')).toBeUndefined()
    expect(read('commuters', 'Commuters on a bridge, their faces not visible.')).toBeUndefined()
  })

  it('draws somebody on a phone when its screen is out of sight', () => {
    const read = (picture: string) => [...readDrawings(JSON.stringify({ adegan: [{ no: 1, subject: 'person holding smartphone', kind: 'smartphone', picture }] }), [0], new Map(), '').plans.keys()]
    expect(read('A person on a terrace seen from behind, screen not visible.')).toEqual([0])
    expect(read('A smartphone in a hand above a wooden table.')).toEqual([])
    expect(read('A man seen from behind with a blank screen.')).toEqual([])
  })

  it('draws nothing that comes out as an empty box, and skips a scene only until enough have a picture', () => {
    const rows = [
      { no: 1, subject: 'hand holding a smartphone', kind: 'smartphone', picture: 'A phone on a table.' },
      { no: 2, subject: 'shop counter', kind: 'counter', picture: 'A counter with a blank white sign.' },
      { no: 3, lewati: true }, { no: 4, subject: 'clay jar', kind: 'jar', picture: 'A jar on a step.' },
    ]
    const read = (full: boolean) => readDrawings(answer(...rows), [0, 1, 2, 3], new Map(), '', full)
    expect([[...read(false).plans.keys()], read(false).without, read(false).issues.map((issue) => issue.slice(0, 20))]).toEqual([[3], [2], ['Adegan 1: "smartphon', 'Adegan 2: "blank whi']])
    expect(read(true).without).toEqual([])
    expect(read(true).issues[2]).toContain('harus digambar')
  })

  it('gives no two drawings the same distance and angle, and neighbours another distance', () => {
    const made: Drawings = new Map()
    for (let scene = 0; scene < 9; scene++) made.set(scene, { subject: '', kind: '', picture: '', ...framing(scene, { distance: 'close', angle: 'top' }, made) })
    const all = [...made.values()]
    expect(all[0]).toMatchObject({ distance: 'close', angle: 'top' })
    expect(new Set(all.map(({ distance, angle }) => `${distance} ${angle}`)).size).toBe(9)
    expect(all.some(({ distance }, scene) => scene > 0 && all[scene - 1].distance === distance)).toBe(false)
  })

  it('takes out what is off its sentence, flawed or a repeat: of twins the drawing before the photo', () => {
    const shots = (['news', 'ai', 'ai', 'found', 'found', 'ai'] as const).map((by, scene) => ({ scene, by, assetId: scene === 5 ? 'a2' : `a${scene}` }))
    const reviews = parseReelReview(JSON.stringify({ gambar: [
      { no: 1, cocok: 3, sama: [2] }, { no: 2, cocok: 9, sama: [1, 3], pusat: [70, 25] }, { no: 3, cocok: 8, sama: [6] },
      { no: 4, isi: 'roti', cocok: 5 }, { no: 5, cocok: 9, cacat: 'tangan lepas', pusat: [170, 25] }, { no: 6, cocok: 8, sama: [3, 99] },
    ] }), 6)
    expect([reviews[1]?.aim, reviews[4]?.aim, reviews[0]?.aim]).toEqual([{ x: 0.7, y: 0.25 }, null, null])
    expect([...reviewFaults(reviews, shots)]).toEqual([[0, 'cocok 3: '], [3, 'cocok 5: roti'], [4, 'cacat: tangan lepas'], [2, 'sama dengan gambar adegan 2']])
    const pair = [{ scene: 0, by: 'found', assetId: 'b0' }, { scene: 0, by: 'found', assetId: 'b1' }] as const
    const twins = parseReelReview(JSON.stringify({ gambar: [{ no: 1, cocok: 7, sama: [2] }, { no: 2, cocok: 8, sama: [1] }] }), 2)
    expect([...reviewFaults(twins, pair)]).toEqual([[0, 'sama dengan gambar adegan 1']])
    expect([...reviewFaults(twins, pair.map((shot) => ({ ...shot, film: true })))]).toEqual([])
    // A film that looks like a photo stays, though the photo fits better.
    expect([...reviewFaults(twins, pair.map((shot, at) => ({ ...shot, by: 'found' as const, film: at === 0 })))]).toEqual([[1, 'sama dengan gambar adegan 1']])
  })

  it('takes out a picture that says the opposite of its sentence, however well it fits', () => {
    const shots = (['news', 'found', 'ai', 'found', 'news'] as const).map((by, scene) => ({ scene, by, assetId: `a${scene}` }))
    const row = (no: number, lawan: unknown, cacat = '') => ({ no, isi: '', cocok: 9, lawan, cacat })
    const reviews = parseReelReview(JSON.stringify({ gambar: [row(1, 'mesin modern'), row(2, 'mesin modern'), row(3, 'kopi krim'), row(4, 'Tidak ada'), row(5, '', 'kusam')] }), 5)
    expect([...reviewFaults(reviews, shots)]).toEqual([[1, 'berlawanan dengan kalimatnya: mesin modern'], [2, 'berlawanan dengan kalimatnya: kopi krim'], [4, 'cacat: kusam']])
  })
})
