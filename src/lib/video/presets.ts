/**
 * Gaya siap pakai editor video, dari Design Agent. Kata Inggris yang belum ditulis tampil dalam bahasa Indonesia.
 */
import type { Locale } from '@/i18n/locale-config'
import type { Anim, Captions, TextItem, TextStyle, Transition } from './doc'
import { SMALL_STYLE } from './defaults'

/** Pita yang tertutup antarmuka Reels, pecahan tinggi/lebar kanvas 9:16. Dipakai garis bantu dan posisi bawaan. */
export const SAFE = { top: 0.14, bottom: 0.35, side: 0.06 } as const

export interface Words { id: string; en?: string }

export const inLanguage = (words: Words, locale: Locale) => (locale === 'en' && words.en) || words.id

const plain: TextStyle = {
  font: 'Plus Jakarta Sans', size: 0.08, weight: 800, italic: false, uppercase: false, align: 'center', color: '#ffffff',
  stroke: null, shadow: false, box: null, lineHeight: 1.15, letterSpacing: 0,
}

export interface TextPreset {
  id: string
  name: Words
  /** Kapan dipakai, satu kalimat, jadi tooltip dan label pembaca layar. */
  hint: Words
  /** Contoh di ubin, dan isi teks yang baru ditambahkan. */
  sample: Words
  y: number
  width: number
  enter: Anim
  exit: Anim
  enterMs?: number
  style: TextStyle
}

export const TEXT_PRESETS: readonly TextPreset[] = [
  { id: 'judul', name: { id: 'Judul', en: 'Title' }, hint: { id: 'Judul besar di awal video', en: 'A big title at the start of the video' }, sample: { id: 'Judul besar', en: 'Big title' }, y: 0.25, width: 0.86, enter: 'pop', exit: 'fade',
    style: { ...plain, size: 0.1, shadow: true, lineHeight: 1.08, letterSpacing: -0.02 } },
  { id: 'berita', name: { id: 'Berita', en: 'News' }, hint: { id: 'Pokok berita dalam kotak gelap', en: 'The main point of a story, in a dark box' }, sample: { id: 'Pokok berita', en: 'Headline' }, y: 0.52, width: 0.86, enter: 'slideRight', exit: 'fade',
    style: { ...plain, font: 'Barlow Condensed', size: 0.082, weight: 700, align: 'left', box: { color: '#171827', opacity: 0.92, radius: 0.012 }, lineHeight: 1.12 } },
  { id: 'label', name: { id: 'Label', en: 'Label' }, hint: { id: 'Nama produk atau topik', en: 'A product or topic name' }, sample: { id: 'Es kopi aren', en: 'Iced palm coffee' }, y: 0.22, width: 0.8, enter: 'slideLeft', exit: 'fade',
    style: { ...plain, font: 'Poppins', size: 0.064, weight: 700, color: '#2b1b10', box: { color: '#ffc857', opacity: 1, radius: 0.03 }, lineHeight: 1.25 } },
  { id: 'harga', name: { id: 'Harga', en: 'Price' }, hint: { id: 'Harga yang harus langsung terlihat', en: 'A price that must stand out' }, sample: { id: 'Rp25.000', en: 'Rp25,000' }, y: 0.42, width: 0.9, enter: 'bounce', exit: 'pop',
    style: { ...plain, font: 'Anton', size: 0.17, weight: 400, color: '#ffd43b', stroke: { color: '#171827', width: 0.008 }, shadow: true, lineHeight: 1 } },
  { id: 'promo', name: { id: 'Promo', en: 'Promo' }, hint: { id: 'Ajakan atau batas waktu', en: 'A call to action or a deadline' }, sample: { id: 'HARI INI SAJA', en: 'TODAY ONLY' }, y: 0.3, width: 0.84, enter: 'pop', exit: 'fade',
    style: { ...plain, font: 'Archivo Black', size: 0.07, weight: 400, uppercase: true, box: { color: '#c8242f', opacity: 1, radius: 0.012 }, lineHeight: 1.2 } },
  { id: 'kutipan', name: { id: 'Kutipan', en: 'Quote' }, hint: { id: 'Ucapan orang atau pelanggan', en: 'Words from a person or a customer' }, sample: { id: '“Rasanya pas”', en: '“Tastes just right”' }, y: 0.4, width: 0.8, enter: 'fade', exit: 'fade',
    style: { ...plain, font: 'Fraunces', size: 0.084, weight: 600, shadow: true, lineHeight: 1.22 } },
  { id: 'tulisan', name: { id: 'Tulisan tangan', en: 'Handwriting' }, hint: { id: 'Sapaan santai', en: 'A casual greeting' }, sample: { id: 'mampir, ya!', en: 'come on by!' }, y: 0.3, width: 0.84, enter: 'typewriter', exit: 'fade',
    style: { ...plain, font: 'Caveat Brush', size: 0.115, weight: 400, color: '#fff3d6', shadow: true, lineHeight: 1.05 } },
  { id: 'sumber', name: { id: 'Sumber', en: 'Source' }, hint: { id: 'Sumber berita atau nama pembuat foto', en: 'A news source or a photo credit' }, sample: { id: 'Sumber: …', en: 'Source: …' }, y: 0.165, width: 0.86, enter: 'fade', exit: 'fade',
    style: { ...SMALL_STYLE, size: 0.032, lineHeight: 1.35 } },
]

export type CaptionLook = Pick<Captions, 'preset' | 'style' | 'highlight' | 'y' | 'wordsPerView' | 'enter' | 'enterMs'>
/** `id` is the style's own name, which two presets of one `look.preset` don't share. */
export interface CaptionPreset { id: string; name: Words; hint: Words; look: CaptionLook }

/** Contoh subtitle di ubin gaya, satu kata per spasi. */
export const CAPTION_SAMPLE: Words = { id: 'Kopi susu gula aren', en: 'Palm sugar milk coffee' }

/** Memilih gaya mengganti semua nilai di `look`; `on` dan `words` milik pengguna tetap. */
export const CAPTION_PRESETS: readonly CaptionPreset[] = [
  { id: 'karaoke', name: { id: 'Karaoke', en: 'Karaoke' }, hint: { id: 'Kata yang diucapkan berganti warna', en: 'The spoken word changes colour' },
    look: { preset: 'karaoke', highlight: '#ffd43b', y: 0.6, wordsPerView: 4, style: { ...plain, size: 0.07, stroke: { color: '#000000', width: 0.007 }, shadow: true } } },
  { id: 'box', name: { id: 'Kotak', en: 'Box' }, hint: { id: 'Kotak warna mengikuti kata', en: 'A colour box follows the word' },
    look: { preset: 'box', highlight: '#6558f5', y: 0.6, wordsPerView: 3, style: { ...plain, font: 'Poppins', size: 0.066, weight: 700, stroke: { color: '#000000', width: 0.006 }, shadow: true } } },
  { id: 'pop', name: { id: 'Muncul', en: 'Pop' }, hint: { id: 'Kata muncul satu per satu', en: 'Words pop up one by one' },
    look: { preset: 'pop', highlight: '#b8f3d6', y: 0.6, wordsPerView: 4, style: { ...plain, font: 'Montserrat', size: 0.068, stroke: { color: '#000000', width: 0.007 }, shadow: true } } },
  { id: 'clean', name: { id: 'Bersih', en: 'Clean' }, hint: { id: 'Tenang, cocok untuk berita', en: 'Calm, good for news' },
    look: { preset: 'clean', highlight: '#ffffff', y: 0.61, wordsPerView: 6, style: { ...plain, font: 'Inter', size: 0.05, weight: 600, box: { color: '#171827', opacity: 0.72, radius: 0.014 }, lineHeight: 1.3 } } },
  { id: 'bold', name: { id: 'Tebal', en: 'Bold' }, hint: { id: 'Huruf besar, cocok untuk promo', en: 'Big letters, good for promos' },
    look: { preset: 'bold', highlight: '#ffd43b', y: 0.58, wordsPerView: 2, style: { ...plain, font: 'Anton', size: 0.11, weight: 400, uppercase: true, stroke: { color: '#000000', width: 0.01 }, shadow: true, lineHeight: 1.05 } } },
]

const loud: TextStyle = { ...plain, uppercase: true, lineHeight: 0.94 }
/** Lines as close as WinNews sets them. */
const tight: TextStyle = { ...loud, lineHeight: 0.85 }

/**
 * Gaya teks besar (`engine/supers.ts`): kata yang diucapkan jadi satu-satunya teks di gambar. Yang pertama dipakai bila
 * tidak ada yang dipilih. `highlight` mewarnai kata kunci.
 */
export const SUPER_PRESETS: readonly CaptionPreset[] = [
  { id: 'tegas', name: { id: 'Tegas', en: 'Bold cut' }, hint: { id: 'Kapital putih, muncul pas diucapkan, diselingi kartu putih', en: 'White capitals on the beat, with white cards in between' },
    look: { preset: 'tegas', highlight: '#ffffff', y: 0.5, wordsPerView: 7, style: { ...tight, font: 'Inter Tight', size: 0.096, weight: 700, letterSpacing: -0.03 } } },
  { id: 'tegas-warna', name: { id: 'Tegas warna', en: 'Bold colour' }, hint: { id: 'Seperti Tegas, kata kuncinya kuning', en: 'Like Bold cut, with the key word in yellow' },
    look: { preset: 'tegas', highlight: '#ffd21f', y: 0.5, wordsPerView: 6, style: { ...tight, font: 'Archivo', size: 0.096, weight: 800, letterSpacing: -0.03 } } },
  { id: 'cerita', name: { id: 'Cerita', en: 'Story' }, hint: { id: 'Huruf berkait kecil, kata kunci jauh lebih besar', en: 'Small serif letters, the key word far larger' },
    look: { preset: 'cerita', highlight: '#ffdf3d', y: 0.45, wordsPerView: 5, style: { ...plain, font: 'DM Serif Display', size: 0.08, weight: 400, shadow: true, letterSpacing: -0.01 } } },
  { id: 'kolase', name: { id: 'Kolase', en: 'Collage' }, hint: { id: 'Foto sobek, kata menyala per huruf', en: 'A torn photo, words that light up letter by letter' },
    look: { preset: 'kolase', highlight: '#ff5c8a', y: 0.55, wordsPerView: 7, style: { ...loud, font: 'Archivo', size: 0.125, weight: 800, shadow: true, letterSpacing: -0.03 } } },
  { id: 'label', name: { id: 'Label', en: 'Tag' }, hint: { id: 'Label kecil, satu kata raksasa, lalu kalimat miring', en: 'A small tag, one huge word, then a slanted line' },
    look: { preset: 'label', highlight: '#ff8fb0', y: 0.45, wordsPerView: 6, style: { ...loud, font: 'Poppins', size: 0.18, weight: 800, shadow: true, letterSpacing: -0.03 } } },
  { id: 'bukti', name: { id: 'Bukti', en: 'Proof' }, hint: { id: 'Poster di awal, lalu kata bergaris tepi', en: 'A poster first, then outlined words' },
    look: { preset: 'bukti', highlight: '#f9cb28', y: 0.58, wordsPerView: 3, style: { ...loud, font: 'Barlow Condensed', size: 0.125, weight: 800, shadow: true, letterSpacing: -0.01 } } },
  { id: 'bukti-merah', name: { id: 'Bukti merah', en: 'Proof red' }, hint: { id: 'Seperti Bukti, untuk peringatan', en: 'Like Proof, for a warning' },
    look: { preset: 'bukti', highlight: '#ff4b3e', y: 0.58, wordsPerView: 3, style: { ...loud, font: 'Barlow Condensed', size: 0.125, weight: 800, shadow: true, letterSpacing: -0.01 } } },
]
/** The subtitles in another look; nothing of the one before stays. */
export const withLook = (captions: Captions, look: CaptionLook): Captions => ({ ...captions, enter: undefined, enterMs: undefined, ...look })

export const superPreset = (id: unknown): CaptionPreset | undefined => SUPER_PRESETS.find((preset) => preset.id === id)

export interface TransitionPack {
  id: string
  name: Words
  hint: Words
  /** Dipakai bergiliran untuk sambungan ke-1, ke-2, dan seterusnya. */
  steps: readonly { kind: Transition; durationMs: number }[]
}

export const TRANSITION_PACKS: readonly TransitionPack[] = [
  { id: 'berita', name: { id: 'Berita', en: 'News' }, hint: { id: 'Cepat dan tegas', en: 'Quick and firm' },
    steps: [{ kind: 'pushLeft', durationMs: 300 }, { kind: 'wipeLeft', durationMs: 300 }, { kind: 'slideUp', durationMs: 300 }] },
  { id: 'berita-tenang', name: { id: 'Berita tenang', en: 'Calm news' }, hint: { id: 'Untuk kabar duka atau serius', en: 'For sad or serious news' },
    steps: [{ kind: 'fade', durationMs: 500 }] },
  { id: 'jualan', name: { id: 'Jualan', en: 'Sales' }, hint: { id: 'Ramai, produk terasa hidup', en: 'Lively, the product feels alive' },
    steps: [{ kind: 'zoom', durationMs: 350 }, { kind: 'slideLeft', durationMs: 350 }, { kind: 'circle', durationMs: 450 }, { kind: 'pushUp', durationMs: 350 }] },
  { id: 'jualan-halus', name: { id: 'Jualan halus', en: 'Soft sales' }, hint: { id: 'Untuk produk yang ditampilkan rapi', en: 'For a product shown neatly' },
    steps: [{ kind: 'fade', durationMs: 400 }, { kind: 'slideLeft', durationMs: 500 }, { kind: 'blur', durationMs: 450 }] },
]

/** Ukuran item teks baru dari sebuah gaya; panggil lewat newText(). */
export const textFromPreset = (preset: TextPreset): Pick<TextItem, 'width' | 'style' | 'enter' | 'exit' | 'enterMs'> & { y: number } => ({
  y: preset.y, width: preset.width, style: preset.style, enter: preset.enter, exit: preset.exit, enterMs: preset.enterMs,
})
