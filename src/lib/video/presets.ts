/**
 * Gaya siap pakai editor video, dari Design Agent. Kata Inggris yang belum ditulis tampil dalam bahasa Indonesia.
 */
import type { Locale } from '@/i18n/locale-config'
import type { Anim, Captions, TextItem, TextStyle, Transition } from './doc'
import { softBox } from './engine/soft'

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
  style: TextStyle
}

export const TEXT_PRESETS: readonly TextPreset[] = [
  { id: 'judul', name: { id: 'Judul', en: 'Title' }, hint: { id: 'Judul besar di awal video' }, sample: { id: 'Judul besar' }, y: 0.25, width: 0.86, enter: 'pop', exit: 'fade',
    style: { ...plain, size: 0.1, shadow: true, lineHeight: 1.08, letterSpacing: -0.02 } },
  { id: 'berita', name: { id: 'Berita', en: 'News' }, hint: { id: 'Pokok berita, kotak gelap' }, sample: { id: 'Pokok berita' }, y: 0.52, width: 0.86, enter: 'slideRight', exit: 'fade',
    style: { ...plain, font: 'Barlow Condensed', size: 0.082, weight: 700, align: 'left', box: { color: '#171827', opacity: 0.92, radius: 0.012 }, lineHeight: 1.12 } },
  { id: 'label', name: { id: 'Label', en: 'Label' }, hint: { id: 'Nama produk atau topik' }, sample: { id: 'Es kopi aren' }, y: 0.22, width: 0.8, enter: 'slideLeft', exit: 'fade',
    style: { ...plain, font: 'Poppins', size: 0.064, weight: 700, color: '#2b1b10', box: { color: '#ffc857', opacity: 1, radius: 0.03 }, lineHeight: 1.25 } },
  { id: 'harga', name: { id: 'Harga', en: 'Price' }, hint: { id: 'Angka harga yang harus terlihat' }, sample: { id: 'Rp25.000' }, y: 0.42, width: 0.9, enter: 'bounce', exit: 'pop',
    style: { ...plain, font: 'Anton', size: 0.17, weight: 400, color: '#ffd43b', stroke: { color: '#171827', width: 0.008 }, shadow: true, lineHeight: 1 } },
  { id: 'promo', name: { id: 'Promo', en: 'Promo' }, hint: { id: 'Ajakan atau batas waktu' }, sample: { id: 'HARI INI SAJA' }, y: 0.3, width: 0.84, enter: 'pop', exit: 'fade',
    style: { ...plain, font: 'Archivo Black', size: 0.07, weight: 400, uppercase: true, box: { color: '#c8242f', opacity: 1, radius: 0.012 }, lineHeight: 1.2 } },
  { id: 'kutipan', name: { id: 'Kutipan', en: 'Quote' }, hint: { id: 'Ucapan orang atau pelanggan' }, sample: { id: '“Rasanya pas”' }, y: 0.4, width: 0.8, enter: 'fade', exit: 'fade',
    style: { ...plain, font: 'Fraunces', size: 0.084, weight: 600, shadow: true, lineHeight: 1.22 } },
  { id: 'tulisan', name: { id: 'Tulisan tangan', en: 'Handwriting' }, hint: { id: 'Sapaan santai' }, sample: { id: 'mampir, ya!' }, y: 0.3, width: 0.84, enter: 'typewriter', exit: 'fade',
    style: { ...plain, font: 'Caveat Brush', size: 0.115, weight: 400, color: '#fff3d6', shadow: true, lineHeight: 1.05 } },
  { id: 'sumber', name: { id: 'Sumber', en: 'Source' }, hint: { id: 'Sumber berita atau kredit foto' }, sample: { id: 'Sumber: …' }, y: 0.165, width: 0.86, enter: 'fade', exit: 'fade',
    style: { ...plain, font: 'Inter', size: 0.032, weight: 600, box: softBox(), lineHeight: 1.35 } },
]

export type CaptionLook = Pick<Captions, 'preset' | 'style' | 'highlight' | 'y' | 'wordsPerView'>
export interface CaptionPreset { id: Captions['preset']; name: Words; hint: Words; look: CaptionLook }

/** Contoh subtitle di ubin gaya, satu kata per spasi. */
export const CAPTION_SAMPLE: Words = { id: 'Kopi susu gula aren' }

/** Memilih gaya mengganti semua nilai di `look`; `on` dan `words` milik pengguna tetap. */
export const CAPTION_PRESETS: readonly CaptionPreset[] = [
  { id: 'karaoke', name: { id: 'Karaoke', en: 'Karaoke' }, hint: { id: 'Kata yang diucapkan berganti warna' },
    look: { preset: 'karaoke', highlight: '#ffd43b', y: 0.6, wordsPerView: 4, style: { ...plain, size: 0.07, stroke: { color: '#171827', width: 0.006 }, box: softBox(0.7) } } },
  { id: 'box', name: { id: 'Kotak', en: 'Box' }, hint: { id: 'Kotak warna mengikuti kata' },
    look: { preset: 'box', highlight: '#6558f5', y: 0.6, wordsPerView: 3, style: { ...plain, font: 'Poppins', size: 0.066, weight: 700, stroke: { color: '#171827', width: 0.005 }, box: softBox(0.7) } } },
  { id: 'pop', name: { id: 'Muncul', en: 'Pop' }, hint: { id: 'Kata muncul satu per satu' },
    look: { preset: 'pop', highlight: '#b8f3d6', y: 0.6, wordsPerView: 4, style: { ...plain, font: 'Montserrat', size: 0.068, shadow: true, box: softBox(0.7) } } },
  { id: 'clean', name: { id: 'Bersih', en: 'Clean' }, hint: { id: 'Tenang, cocok untuk berita' },
    look: { preset: 'clean', highlight: '#ffffff', y: 0.61, wordsPerView: 6, style: { ...plain, font: 'Inter', size: 0.05, weight: 600, box: { color: '#171827', opacity: 0.72, radius: 0.014 }, lineHeight: 1.3 } } },
  { id: 'bold', name: { id: 'Tebal', en: 'Bold' }, hint: { id: 'Huruf besar, cocok untuk promo' },
    look: { preset: 'bold', highlight: '#ffd43b', y: 0.58, wordsPerView: 2, style: { ...plain, font: 'Anton', size: 0.11, weight: 400, uppercase: true, stroke: { color: '#171827', width: 0.01 }, lineHeight: 1.05, box: softBox(0.7) } } },
]

export interface TransitionPack {
  id: string
  name: Words
  hint: Words
  /** Dipakai bergiliran untuk sambungan ke-1, ke-2, dan seterusnya. */
  steps: readonly { kind: Transition; durationMs: number }[]
}

export const TRANSITION_PACKS: readonly TransitionPack[] = [
  { id: 'berita', name: { id: 'Berita', en: 'News' }, hint: { id: 'Cepat dan tegas' },
    steps: [{ kind: 'pushLeft', durationMs: 300 }, { kind: 'wipeLeft', durationMs: 300 }, { kind: 'slideUp', durationMs: 300 }] },
  { id: 'berita-tenang', name: { id: 'Berita tenang', en: 'Calm news' }, hint: { id: 'Untuk kabar duka atau serius' },
    steps: [{ kind: 'fade', durationMs: 500 }] },
  { id: 'jualan', name: { id: 'Jualan', en: 'Sales' }, hint: { id: 'Ramai, produk terasa hidup' },
    steps: [{ kind: 'zoom', durationMs: 350 }, { kind: 'slideLeft', durationMs: 350 }, { kind: 'circle', durationMs: 450 }, { kind: 'pushUp', durationMs: 350 }] },
  { id: 'jualan-halus', name: { id: 'Jualan halus', en: 'Soft sales' }, hint: { id: 'Untuk produk yang ditampilkan rapi' },
    steps: [{ kind: 'fade', durationMs: 400 }, { kind: 'slideLeft', durationMs: 500 }, { kind: 'blur', durationMs: 450 }] },
]

/** Ukuran item teks baru dari sebuah gaya; panggil lewat newText(). */
export const textFromPreset = (preset: TextPreset): Pick<TextItem, 'width' | 'style' | 'enter' | 'exit'> & { y: number } => ({
  y: preset.y, width: preset.width, style: preset.style, enter: preset.enter, exit: preset.exit,
})
