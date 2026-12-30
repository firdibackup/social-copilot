/**
 * More ready-made texts for the Text panel, in groups. The looks and how they are combined come from CanCut 0.5.2
 * (src/ui/cards.rs, src/ui/gaya.rs), MIT License, Copyright (c) 2026 Vexana Digital; the notice is in
 * engine/fx/LICENSE-CANCUT.txt. Fonts it takes from Windows are replaced by the nearest of the catalogue, and texts at
 * the very top or bottom stand inside the part of the picture that Reels leaves free.
 */
import { BUBBLES, WORD_FX, type Anim, type Bubble, type TextStyle, type WordFx } from './doc'
import type { TextPreset, Words } from './presets'

const plain: TextStyle = {
  font: 'Open Sans', size: 0.08, weight: 700, italic: false, uppercase: false, align: 'center', color: '#ffffff',
  stroke: null, shadow: true, box: null, lineHeight: 1.2, letterSpacing: 0,
}
/** An outline as a share of the letters. */
type Looks = Partial<Omit<TextStyle, 'stroke' | 'box'>> & { edge?: readonly [share: number, color?: string]; box?: { color: string; opacity?: number; shape?: Bubble } }
type Move = readonly [enter: Anim, enterMs: number]

const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** `y` is measured from the middle of the picture. */
function text(name: Words, sample: Words, y: number, { edge, box, ...style }: Looks, move?: Move): TextPreset {
  const size = style.size ?? plain.size
  return {
    id: slug(name.id), name, hint: name, sample, y: Math.min(0.6, Math.max(0.18, 0.5 + y)), width: 0.86,
    enter: move?.[0] ?? 'none', exit: 'none', ...(move ? { enterMs: move[1] } : {}),
    style: {
      ...plain, ...style,
      stroke: edge ? { color: edge[1] ?? '#000000', width: size * edge[0] } : null,
      box: box ? { color: box.color, opacity: box.opacity ?? 1, radius: size * 0.2, ...(box.shape ? { shape: box.shape } : {}) } : null,
    },
  }
}
const say = (id: string, en?: string): Words => ({ id, ...(en ? { en } : {}) })
const BLACK = 'Archivo Black'
const ONE_WEIGHT = [BLACK, 'Anton']
const face = (font: string): Looks => ({ font, weight: ONE_WEIGHT.includes(font) ? 400 : 700 })

const COLORS = [
  ['kuning', 'yellow', '#ffd632', '#2c2204'], ['toska', 'teal', '#28d2c8', '#042c2e'], ['merah', 'red', '#e8303e', '#3c040c'],
  ['ungu', 'purple', '#8254f0', '#1a0a42'], ['biru', 'blue', '#2c76f0', '#061846'], ['jingga', 'orange', '#ff8c28', '#421a02'],
  ['hijau', 'green', '#34ba60', '#043014'], ['putih', 'white', '#ffffff', '#1a1c22'],
] as const
const rgb = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16))
const isLight = (color: string) => { const [r, g, b] = rgb(color); return r * 3 + g * 6 + b > 1500 }
const ink = (color: string) => isLight(color) ? '#16161a' : '#ffffff'
const darker = (color: string, by: number) => `#${rgb(color).map((part) => Math.floor(part / by).toString(16).padStart(2, '0')).join('')}`

const FX_NAMES: Record<WordFx, readonly [string, string]> = {
  color: ['ganti warna', 'colour'], mark: ['kotak kata', 'word box'], grow: ['membesar', 'growing'], underline: ['garis bawah', 'underline'],
  sing: ['karaoke', 'karaoke'], reveal: ['kata muncul', 'word by word'], single: ['satu kata', 'one word'], shine: ['menyala', 'lit'], dim: ['fokus', 'focus'],
}
const BUBBLE_NAMES: Record<Bubble, readonly [string, string, Words]> = {
  round: ['bulat', 'Round', say('Halo!', 'Hello!')], square: ['kotak', 'Square', say('Oke, siap', 'OK, ready')],
  oval: ['lonjong', 'Oval', say('Benarkah?', 'Really?')], think: ['pikiran', 'Thought', say('Hmm...')],
  shout: ['teriak', 'Shout', say('AWAS!', 'WATCH OUT!')], whisper: ['bisik', 'Whisper', say('Psst...')],
  note: ['catatan', 'Note', say('Catatan', 'Note')], tag: ['label harga', 'Price tag', say('Rp25.000', 'Rp25,000')],
}

const basic: TextPreset[] = [
  text(say('Judul putih', 'White title'), say('Judul', 'Title'), 0, { size: 0.14 }),
  text(say('Teks biasa', 'Plain text'), say('Teks', 'Text'), 0, { size: 0.07, weight: 400 }),
  text(say('Keterangan bawah', 'Caption below'), say('Nama · Keterangan', 'Name · Detail'), 0.34, { size: 0.05, shadow: false, box: { color: '#000000', opacity: 0.6 } }),
  text(say('Kutipan miring', 'Slanted quote'), say('Sebuah kutipan', 'A quote'), 0, { size: 0.07, font: 'Gelasio', italic: true, weight: 400 }),
]

const title = say('JUDUL', 'TITLE')
const titles: TextPreset[] = [
  text(say('Garis tepi', 'Outline'), say('Seru!', 'So fun!'), -0.2, { size: 0.12, edge: [0.1], color: '#ffe25c' }),
  text(say('Label terang', 'Bright label'), say('Baru', 'New'), -0.36, { size: 0.055, color: '#18181a', shadow: false, box: { color: '#ffffff' } }),
  text(say('Gradasi senja', 'Dusk blend'), say('SENJA', 'DUSK'), 0, { size: 0.15, color: '#ffd65a', gradient: '#ff4a82' }),
  text(say('Emas', 'Gold'), say('EMAS', 'GOLD'), 0, { size: 0.14, font: 'Gelasio', color: '#fff0b2', gradient: '#be8022', edge: [0.03, '#462a06'] }),
  text(say('Es', 'Ice'), say('DINGIN', 'COLD'), 0, { size: 0.13, gradient: '#5abeff', edge: [0.04, '#123c78'] }),
  text(say('Lega', 'Airy'), say('SINEMA', 'CINEMA'), 0, { size: 0.08, weight: 400, letterSpacing: 0.45 }, ['fade', 1000]),
  text(say('Komik', 'Comic'), say('BUM!', 'BOOM!'), -0.1, { size: 0.16, ...face('Anton'), color: '#ffe83c', edge: [0.12, '#c81e1e'] }, ['spring', 600]),
  ...([['Klasik', 'Classic', 'Gelasio'], ['Poster', 'Poster', 'Anton'], ['Kokoh', 'Solid', BLACK], ['Kode', 'Code', 'Inconsolata'], ['Ceria', 'Cheerful', 'Comic Neue']] as const).flatMap(([id, en, font]) =>
    ([['api', 'fire', '#ffe25a', '#ff421e'], ['laut', 'sea', '#befff6', '#1e6eff'], ['permen', 'candy', '#ffd6ee', '#f03caa'], ['daun', 'leaf', '#e8ffaa', '#1ea05a']] as const).map(([tone, toneEn, from, to]) =>
      text(say(`${id} ${tone}`, `${en} ${toneEn}`), title, 0, { size: 0.13, ...face(font), color: from, gradient: to, edge: [0.035, darker(to, 4)] }))),
]

const neonLook = (color: string, glow: string): Looks => ({ size: 0.13, color, glow, shadow: false, letterSpacing: 0.04 })
const neon: TextPreset[] = [
  text(say('Neon biru', 'Blue neon'), say('NEON'), 0, neonLook('#e1faff', '#008cff')),
  text(say('Neon merah muda', 'Pink neon'), say('MALAM', 'NIGHT'), 0, neonLook('#ffe8f6', '#ff2896')),
  text(say('Neon hijau', 'Green neon'), say('LEVEL'), 0, neonLook('#ecffe8', '#28e65a')),
  text(say('Lampu berkedip', 'Flickering sign'), say('BUKA', 'OPEN'), 0, neonLook('#fff4d6', '#ff8200'), ['glitch', 800]),
  ...([['jingga', 'Orange', '#fff0e0', '#ff7800'], ['kuning', 'Yellow', '#fffce0', '#ffc800'], ['toska', 'Teal', '#e2fffa', '#00dcbe'], ['merah', 'Red', '#ffe6e6', '#ff1428'],
    ['putih', 'White', '#ffffff', '#bec8dc'], ['limau', 'Lime', '#f6ffdc', '#96ff00'], ['magenta', 'Magenta', '#ffe2ff', '#ff00dc'], ['nila', 'Indigo', '#e8e6ff', '#503cff']] as const).map(([id, en, core, glow]) =>
    text(say(`Neon ${id}`, `${en} neon`), say('NEON'), 0, neonLook(core, glow), ['glitch', 600])),
]

const moving: TextPreset[] = [
  text(say('Mesin ketik', 'Typewriter'), say('Mengetik...', 'Typing...'), 0, { size: 0.08, font: 'Inconsolata', weight: 400, box: { color: '#000000', opacity: 0.6 } }, ['typewriter', 1400]),
  text(say('Loncat masuk', 'Jump in'), say('Halo!', 'Hello!'), 0, { size: 0.14, color: '#ff785a', edge: [0.08, '#ffffff'] }, ['spring', 700]),
  text(say('Tersingkap', 'Unveiled'), say('Bab satu', 'Chapter one'), 0, { size: 0.11 }, ['wipe', 900]),
  ...([['flyLeft', 'dari kanan', 'from the right'], ['flyRight', 'dari kiri', 'from the left'], ['flyDown', 'dari atas', 'from above'], ['flyUp', 'dari bawah', 'from below'],
    ['zoomIn', 'membesar', 'growing'], ['zoomOut', 'mengecil', 'shrinking'], ['spin', 'berputar', 'spinning'], ['blur', 'dari buram', 'out of a blur'], ['glitch', 'glitch', 'glitch']] as const).flatMap(([anim, id, en], i) => {
    const [, , color, dark] = COLORS[(i * 5) % 8]
    return [
      text(say(`Judul ${id}`, `Title ${en}`), say('Judul', 'Title'), 0, { size: 0.14, color, edge: [0.06, dark] }, [anim, 700]),
      text(say(`Kotak ${id}`, `Box ${en}`), say('Keterangan', 'Detail'), 0.2, { size: 0.06, color: ink(color), shadow: false, box: { color } }, [anim, 500]),
    ]
  }),
]

const both = say('Nama lengkap\nJabatan', 'Full name\nJob title')
const names: TextPreset[] = COLORS.slice(0, 7).flatMap(([id, en, color, dark]) => {
  const small = { size: 0.045, align: 'left' } as const
  return [
    text(say(`Nama blok ${id}`, `Name on ${en}`), both, 0.33, { ...small, color: ink(color), shadow: false, box: { color } }, ['flyRight', 500]),
    text(say(`Nama kaca ${id}`, `Name on glass, ${en}`), both, 0.33, { ...small, color, shadow: false, box: { color: '#0c0e14', opacity: 0.55 } }, ['fade', 500]),
    text(say(`Nama tepi ${id}`, `Name outlined, ${en}`), both, 0.33, { ...small, color: isLight(color) ? color : '#ffffff', edge: [0.12, isLight(color) ? dark : color] }, ['flyUp', 400]),
    text(say(`Nama label ${id}`, `Name tag, ${en}`), say('Nama lengkap', 'Full name'), 0.34, { ...small, color: ink(color), shadow: false, box: { color, shape: 'tag' } }, ['wipe', 600]),
  ]
})

const kinetic: TextPreset[] = WORD_FX.flatMap((fx, i) => COLORS.slice(0, 4).map(([id, en, color]) => {
  const [name, nameEn] = FX_NAMES[fx]
  return text(say(`Kinetik ${name} ${id}`, `Kinetic ${nameEn}, ${en}`), say('Kata demi kata', 'Word after word'), 0, {
    ...face(['Open Sans', BLACK, 'Anton'][i % 3]), size: fx === 'single' ? 0.15 : 0.09, uppercase: i % 2 === 0, shadow: false,
    word: { fx, color }, ...(fx === 'mark' || fx === 'shine' ? {} : { edge: [0.08] as const }),
  }, i % 3 === 2 ? ['spring', 400] : undefined)
}))

const bubbles: TextPreset[] = BUBBLES.flatMap((shape, i) => [7, i % 3, 3 + (i % 2), 5 + (i % 2)].map((at) => {
  const [id, en, color] = COLORS[at]
  const [name, nameEn, sample] = BUBBLE_NAMES[shape]
  return text(say(`Balon ${name} ${id}`, `${nameEn} bubble, ${en}`), sample, -0.12, { size: 0.075, color: ink(color), shadow: false, box: { color, shape } }, ['zoomIn', 300])
}))

const SOCIAL = [
  ['Ikuti saya', 'Follow me'], ['Suka dan bagikan', 'Like and share'], ['Simpan dulu', 'Save this'], ['Geser ke atas', 'Swipe up'], ['Tautan di bio', 'Link in bio'],
  ['Komentar di bawah', 'Comment below'], ['Bagian 1', 'Part 1'], ['Bagian 2', 'Part 2'], ['Tonton sampai habis', 'Watch to the end'], ['Promo hari ini', 'Today only'],
  ['Diskon 50%', '50% off'], ['Gratis ongkir', 'Free delivery'], ['Baru datang', 'Just arrived'], ['Stok terbatas', 'Limited stock'], ['Sebelum', 'Before'], ['Sesudah', 'After'],
  ['Tips cepat', 'Quick tip'], ['Langkah 1', 'Step 1'],
] as const
const social: TextPreset[] = SOCIAL.map(([id, en], i) => {
  const [, , color, dark] = COLORS[(i * 3 + 1) % 8]
  const looks: Looks = [
    { color: ink(color), shadow: false, box: { color, shape: 'round' as const } },
    { color: ink(color), shadow: false, uppercase: true, box: { color } },
    { color: isLight(color) ? color : '#ffffff', edge: [0.13, isLight(color) ? dark : color] as const, uppercase: true },
  ][i % 3]
  return text(say(id, en), say(id, en), 0.26, { size: 0.07, ...looks }, ([['spring', 450], ['flyUp', 450], ['zoomIn', 450]] as const)[i % 3])
})

const MOMENTS = [
  ['Selamat ulang tahun', 'Happy birthday'], ['Selamat Idulfitri', 'Happy Eid'], ['Ramadan mubarak'], ['Selamat Natal', 'Merry Christmas'], ['Selamat tahun baru', 'Happy new year'],
  ['Hari kemerdekaan', 'Independence day'], ['Selamat menikah', 'Happy wedding'], ['Selamat wisuda', 'Happy graduation'], ['Selamat datang', 'Welcome'], ['Selamat pagi', 'Good morning'],
  ['Selamat malam', 'Good night'], ['Terima kasih', 'Thank you'], ['Sampai jumpa', 'See you'], ['Liburan', 'Holiday'], ['Jalan-jalan', 'A day out'], ['Kuliner hari ini', 'Food of the day'],
  ['Masak yuk', 'Let’s cook'], ['Olahraga pagi', 'Morning workout'], ['Keluarga kecilku', 'My little family'], ['Kenangan', 'Memories'], ['Cerita hari ini', 'Today’s story'],
  ['Hari pertama', 'Day one'], ['Di balik layar', 'Behind the scenes'], ['Tamat', 'The end'],
] as const
const PAIRS = [['#fff0b2', '#c48424'], ['#ffdcf0', '#ff50a0'], ['#dcffec', '#28aa6e'], ['#e1f5ff', '#3c8cff'], ['#ffe282', '#ff5c28'], ['#f4e4ff', '#9650f0']] as const
const moments: TextPreset[] = MOMENTS.map(([id, en], i) => {
  const [from, to] = PAIRS[i % 6]
  const looks: Looks = [
    { font: 'Gelasio', color: from, gradient: to },
    { font: 'Gelasio', italic: true, glow: to, shadow: false },
    { weight: 400, letterSpacing: 0.22, uppercase: true, size: 0.06, color: from },
    { color: from, edge: [0.09, darker(to, 3)] as const },
  ][i % 4]
  return text(say(id, en), say(id, en), 0, { size: 0.1, ...looks }, ([['fade', 900], ['blur', 900], ['wipe', 900], ['flyUp', 900]] as const)[i % 4])
})

/** After the first group of the panel, our own `TEXT_PRESETS`. */
export const TEXT_GROUPS = [
  { id: 'basic', presets: basic }, { id: 'title', presets: titles }, { id: 'neon', presets: neon }, { id: 'moving', presets: moving }, { id: 'name', presets: names },
  { id: 'kinetic', presets: kinetic }, { id: 'bubble', presets: bubbles }, { id: 'social', presets: social }, { id: 'moment', presets: moments },
] as const satisfies readonly { id: string; presets: readonly TextPreset[] }[]
