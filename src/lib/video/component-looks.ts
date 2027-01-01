import type { Locale } from '@/i18n/locale-config'
import { newOverlay, newText } from './defaults'
import { textUnit, VIDEO_SIZES, type Anim, type Component, type Loop, type Overlay, type TextItem, type TextStyle, type VideoRatio } from './doc'
import type { IconId } from './engine/icons'
import { inLanguage, type Words } from './presets'

/**
 * Ready-made components: several texts, shapes and icons that come in as one thing and can be opened to change any part.
 * Sizes and distances are in `textUnit`s from an anchor in the picture, so one looks the same in every shape of video.
 */

/** What a part lasts inside; the layer shows the first seconds, and can be pulled this long. */
const INSIDE_MS = 20_000
export const LOOK_SHOWN_MS = 4000

const INK = '#171827'
const PAPER = '#ffffff'
const plain: TextStyle = {
  font: 'Plus Jakarta Sans', size: 0.06, weight: 800, italic: false, uppercase: false, align: 'center', color: PAPER,
  stroke: null, shadow: false, box: null, lineHeight: 1.15, letterSpacing: 0,
}

interface Move { at?: number; enter?: Anim; ms?: number; loop?: Loop; turn?: number; opacity?: number }
type Part =
  | { bar: string; x?: number; y?: number; w: number; h: number; round?: number; move?: Move }
  | { say: Words; x?: number; y?: number; w: number; style: Partial<TextStyle>; move?: Move }
  | { icon: IconId; name: Words; x?: number; y?: number; size: number; color: string; move?: Move }

export interface ComponentLook { id: string; name: Words; anchor: readonly [x: number, y: number]; parts: readonly Part[] }

const w = (id: string, en: string): Words => ({ id, en })
const left = (dx: number, width: number) => ({ x: dx + width / 2, w: width })

const NAMES: readonly ComponentLook[] = [
  { id: 'nama-garis', name: w('Nama bergaris', 'Name with a line'), anchor: [0.08, 0.58], parts: [
    { bar: '#ffc857', x: 0.008, y: 0, w: 0.016, h: 0.17, move: { enter: 'slideUp' } },
    { say: w('Nama Lengkap', 'Full Name'), ...left(0.05, 0.7), y: -0.036, style: { size: 0.066, align: 'left', shadow: true }, move: { at: 150, enter: 'slideRight' } },
    { say: w('Pemilik Kopi Senja', 'Owner, Kopi Senja'), ...left(0.05, 0.7), y: 0.044, style: { size: 0.04, weight: 600, align: 'left', color: '#ffe3a3', shadow: true }, move: { at: 300, enter: 'slideRight' } },
  ] },
  { id: 'nama-kartu', name: w('Kartu nama', 'Name card'), anchor: [0.08, 0.58], parts: [
    { bar: PAPER, ...left(0, 0.66), y: 0, h: 0.19, round: 0.16, move: { enter: 'slideRight' } },
    { bar: '#6558f5', x: 0.095, y: 0, w: 0.11, h: 0.11, round: 0.5, move: { at: 150, enter: 'pop' } },
    { icon: 'star', name: w('Bintang', 'Star'), x: 0.095, y: 0, size: 0.06, color: PAPER, move: { at: 250, enter: 'pop' } },
    { say: w('Nama Lengkap', 'Full Name'), ...left(0.175, 0.47), y: -0.03, style: { size: 0.05, align: 'left', color: INK }, move: { at: 250, enter: 'fade' } },
    { say: w('Barista', 'Barista'), ...left(0.175, 0.47), y: 0.038, style: { size: 0.036, weight: 600, align: 'left', color: '#5b5b6b' }, move: { at: 350, enter: 'fade' } },
  ] },
  { id: 'nama-berita', name: w('Pita berita', 'News strap'), anchor: [0.5, 0.58], parts: [
    { bar: '#c8242f', x: -0.3, y: -0.095, w: 0.28, h: 0.066, move: { enter: 'slideRight' } },
    { say: w('TERBARU', 'LATEST'), x: -0.3, y: -0.095, w: 0.28, style: { font: 'Barlow Condensed', size: 0.046, weight: 700, letterSpacing: 0.04 }, move: { at: 120, enter: 'fade' } },
    { bar: INK, y: 0, w: 0.88, h: 0.124, move: { at: 80, enter: 'slideRight' } },
    { say: w('Pokok berita di sini', 'The headline goes here'), y: 0, w: 0.82, style: { font: 'Barlow Condensed', size: 0.068, weight: 700, align: 'left' }, move: { at: 260, enter: 'fade' } },
    { bar: '#ffc857', y: 0.068, w: 0.88, h: 0.012, move: { at: 200, enter: 'wipe' } },
  ] },
  { id: 'lokasi', name: w('Lokasi', 'Location'), anchor: [0.08, 0.2], parts: [
    { bar: '#171827', ...left(0, 0.6), y: 0, h: 0.13, round: 0.5, move: { enter: 'fade', opacity: 0.88 } },
    { icon: 'map-pin', name: w('Lokasi', 'Location'), x: 0.075, y: 0, size: 0.075, color: '#ff5a5f', move: { at: 120, enter: 'bounce' } },
    { say: w('Bandung, Jawa Barat', 'Bandung, West Java'), ...left(0.13, 0.45), y: 0, style: { size: 0.041, weight: 700, align: 'left' }, move: { at: 220, enter: 'fade' } },
  ] },
]

const SELL: readonly ComponentLook[] = [
  { id: 'harga-coret', name: w('Harga coret', 'Price drop'), anchor: [0.5, 0.5], parts: [
    { bar: PAPER, y: 0, w: 0.72, h: 0.32, round: 0.12, move: { enter: 'pop' } },
    { say: w('Rp35.000', 'Rp35,000'), y: -0.09, w: 0.6, style: { size: 0.056, weight: 600, color: '#77778a' }, move: { at: 150, enter: 'fade' } },
    { bar: '#c8242f', y: -0.09, w: 0.3, h: 0.008, move: { at: 700, enter: 'wipe', ms: 350, turn: -4 } },
    { say: w('Rp25.000', 'Rp25,000'), y: 0.045, w: 0.68, style: { font: 'Anton', size: 0.14, weight: 400, color: '#c8242f', lineHeight: 1 }, move: { at: 950, enter: 'bounce' } },
  ] },
  { id: 'diskon', name: w('Stiker diskon', 'Discount badge'), anchor: [0.74, 0.28], parts: [
    { bar: '#c8242f', w: 0.36, h: 0.36, round: 0.5, move: { enter: 'spring' } },
    { bar: '#ffd43b', w: 0.32, h: 0.32, round: 0.5, move: { at: 100, enter: 'spring' } },
    { say: w('DISKON', 'SALE'), y: -0.08, w: 0.3, style: { size: 0.04, weight: 800, color: INK, letterSpacing: 0.06 }, move: { at: 250, enter: 'fade' } },
    { say: w('50%', '50%'), y: 0.03, w: 0.32, style: { font: 'Anton', size: 0.13, weight: 400, color: '#c8242f', lineHeight: 1 }, move: { at: 300, enter: 'pop', loop: 'pulse' } },
  ] },
  { id: 'label-produk', name: w('Label produk', 'Product tag'), anchor: [0.08, 0.5], parts: [
    { bar: '#0f5c4d', ...left(0, 0.62), y: 0, h: 0.21, round: 0.1, move: { enter: 'slideRight' } },
    { say: w('Es Kopi Aren', 'Iced Palm Coffee'), ...left(0.05, 0.55), y: -0.045, style: { font: 'Poppins', size: 0.054, weight: 700, align: 'left' }, move: { at: 180, enter: 'fade' } },
    { bar: '#ffc857', ...left(0.05, 0.27), y: 0.045, h: 0.072, round: 0.5, move: { at: 300, enter: 'pop' } },
    { say: w('Rp18.000', 'Rp18,000'), ...left(0.05, 0.27), y: 0.045, style: { font: 'Poppins', size: 0.04, weight: 700, color: '#2b1b10' }, move: { at: 380, enter: 'fade' } },
  ] },
  { id: 'pesan', name: w('Tombol pesan', 'Order button'), anchor: [0.5, 0.58], parts: [
    { bar: '#ffc857', w: 0.7, h: 0.15, round: 0.5, move: { enter: 'spring', loop: 'pulse' } },
    { icon: 'shopping-cart', name: w('Keranjang', 'Cart'), x: -0.245, size: 0.075, color: '#2b1b10', move: { at: 150, enter: 'pop', loop: 'pulse' } },
    { say: w('Pesan sekarang', 'Order now'), x: 0.055, w: 0.5, style: { size: 0.054, color: '#2b1b10' }, move: { at: 150, enter: 'fade', loop: 'pulse' } },
    { icon: 'cursor-click', name: w('Klik', 'Click'), x: 0.3, y: 0.09, size: 0.1, color: PAPER, move: { at: 700, enter: 'flyUp', loop: 'float' } },
  ] },
  { id: 'ikuti', name: w('Ajakan ikuti', 'Follow prompt'), anchor: [0.5, 0.56], parts: [
    { bar: PAPER, w: 0.8, h: 0.17, round: 0.5, move: { enter: 'slideUp' } },
    { bar: '#ff5a5f', x: -0.315, w: 0.12, h: 0.12, round: 0.5, move: { at: 120, enter: 'pop' } },
    { icon: 'heart', name: w('Hati', 'Heart'), x: -0.315, size: 0.065, color: PAPER, move: { at: 220, enter: 'pop', loop: 'heartbeat' } },
    { say: w('@kopisenja', '@kopisenja'), x: -0.06, w: 0.36, style: { size: 0.044, align: 'left', color: INK }, move: { at: 220, enter: 'fade' } },
    { bar: '#6558f5', x: 0.26, w: 0.22, h: 0.092, round: 0.5, move: { at: 320, enter: 'pop' } },
    { say: w('Ikuti', 'Follow'), x: 0.26, w: 0.22, style: { size: 0.038 }, move: { at: 400, enter: 'fade' } },
  ] },
  { id: 'lonceng', name: w('Pengingat', 'Reminder'), anchor: [0.5, 0.2], parts: [
    { bar: '#ffd43b', w: 0.8, h: 0.14, round: 0.2, move: { enter: 'slideDown' } },
    { icon: 'bell', name: w('Lonceng', 'Bell'), x: -0.32, size: 0.08, color: INK, move: { at: 200, enter: 'pop', loop: 'shake' } },
    { say: w('Simpan dulu, pakai nanti', 'Save this for later'), x: 0.065, w: 0.62, style: { size: 0.043, align: 'left', color: INK }, move: { at: 220, enter: 'fade' } },
  ] },
]

const TALK: readonly ComponentLook[] = [
  { id: 'kutipan', name: w('Kartu kutipan', 'Quote card'), anchor: [0.5, 0.42], parts: [
    { bar: '#fff8ea', w: 0.84, h: 0.5, round: 0.07, move: { enter: 'pop' } },
    { say: w('“', '“'), x: -0.33, y: -0.11, w: 0.16, style: { font: 'Fraunces', size: 0.2, weight: 700, color: '#e07a3f', lineHeight: 1 }, move: { at: 150, enter: 'fade' } },
    { say: w('Rasanya pas, tempatnya nyaman', 'Tastes just right, and a cosy place'), y: -0.01, w: 0.68, style: { font: 'Fraunces', size: 0.062, weight: 600, color: '#2b1b10' }, move: { at: 250, enter: 'fade' } },
    { bar: '#e07a3f', y: 0.115, w: 0.1, h: 0.007, move: { at: 450, enter: 'wipe' } },
    { say: w('Pelanggan Kopi Senja', 'A Kopi Senja customer'), y: 0.17, w: 0.7, style: { size: 0.034, weight: 600, color: '#6b5548' }, move: { at: 550, enter: 'fade' } },
  ] },
  { id: 'bintang', name: w('Ulasan bintang 5', 'Five-star review'), anchor: [0.5, 0.45], parts: [
    { bar: PAPER, w: 0.8, h: 0.3, round: 0.12, move: { enter: 'slideUp' } },
    ...[-2, -1, 0, 1, 2].map((n) => ({ icon: 'star' as const, name: w('Bintang', 'Star'), x: n * 0.105, y: -0.07, size: 0.085, color: '#ffb400', move: { at: 300 + (n + 2) * 120, enter: 'pop' as const } })),
    { say: w('“Pasti balik lagi!”', '“Coming back for sure!”'), y: 0.055, w: 0.72, style: { size: 0.05, color: INK }, move: { at: 950, enter: 'fade' } },
  ] },
  { id: 'tips', name: w('Kotak tips', 'Tip box'), anchor: [0.5, 0.42], parts: [
    { bar: '#171827', w: 0.84, h: 0.34, round: 0.08, move: { enter: 'pop' } },
    { bar: '#b8f3d6', x: -0.22, y: -0.17, w: 0.32, h: 0.088, round: 0.5, move: { at: 200, enter: 'pop' } },
    { icon: 'lightning', name: w('Kilat', 'Lightning'), x: -0.325, y: -0.17, size: 0.05, color: '#0f5c4d', move: { at: 280, enter: 'pop' } },
    { say: w('TIPS 1', 'TIP 1'), x: -0.19, y: -0.17, w: 0.24, style: { size: 0.042, color: '#0f5c4d', letterSpacing: 0.04 }, move: { at: 280, enter: 'fade' } },
    { say: w('Tulis tips singkatmu di sini', 'Write one short tip here'), y: 0.025, w: 0.72, style: { size: 0.056, weight: 700 }, move: { at: 350, enter: 'fade' } },
  ] },
  { id: 'daftar', name: w('Daftar centang', 'Checklist'), anchor: [0.5, 0.4], parts: [
    { bar: PAPER, w: 0.82, h: 0.5, round: 0.08, move: { enter: 'slideUp' } },
    ...([[w('Biji kopi segar', 'Fresh beans'), -0.14], [w('Gula aren asli', 'Real palm sugar'), 0], [w('Siap 5 menit', 'Ready in 5 minutes'), 0.14]] as const).flatMap(([say, y], n): Part[] => [
      { icon: 'check-circle', name: w('Centang', 'Check'), x: -0.31, y, size: 0.09, color: '#1f9d61', move: { at: 350 + n * 500, enter: 'pop' } },
      { say, x: 0.055, y, w: 0.58, style: { size: 0.05, weight: 700, align: 'left', color: INK }, move: { at: 400 + n * 500, enter: 'slideRight' } },
    ]),
  ] },
  { id: 'tanya', name: w('Kotak pertanyaan', 'Question box'), anchor: [0.5, 0.36], parts: [
    { bar: '#6558f5', y: -0.1, w: 0.78, h: 0.13, round: 0.3, move: { enter: 'slideDown' } },
    { say: w('Tanya apa saja', 'Ask me anything'), y: -0.105, w: 0.7, style: { size: 0.044 }, move: { at: 150, enter: 'fade' } },
    { bar: PAPER, y: 0.05, w: 0.78, h: 0.2, round: 0.12, move: { at: 80, enter: 'slideUp' } },
    { say: w('Bukanya sampai jam berapa?', 'How late are you open?'), y: 0.05, w: 0.68, style: { size: 0.05, weight: 700, color: INK }, move: { at: 300, enter: 'typewriter', ms: 1200 } },
  ] },
  { id: 'obrolan', name: w('Obrolan', 'Chat'), anchor: [0.5, 0.42], parts: [
    { bar: PAPER, x: -0.1, y: -0.12, w: 0.6, h: 0.13, round: 0.35, move: { enter: 'pop' } },
    { say: w('Ada yang manis?', 'Anything sweet?'), x: -0.1, y: -0.12, w: 0.5, style: { size: 0.044, weight: 600, align: 'left', color: INK }, move: { at: 100, enter: 'fade' } },
    { bar: '#2c9cf0', x: 0.1, y: 0.04, w: 0.6, h: 0.13, round: 0.35, move: { at: 1000, enter: 'pop' } },
    { say: w('Ada, es kopi aren!', 'Yes, palm coffee!'), x: 0.1, y: 0.04, w: 0.5, style: { size: 0.044, weight: 600, align: 'left' }, move: { at: 1100, enter: 'fade' } },
  ] },
]

const OPEN: readonly ComponentLook[] = [
  { id: 'judul-blok', name: w('Judul blok', 'Block title'), anchor: [0.5, 0.36], parts: [
    { bar: '#ffc857', x: -0.02, y: -0.09, w: 0.7, h: 0.16, move: { enter: 'slideRight', turn: -3 } },
    { say: w('CARA BIKIN', 'HOW TO MAKE'), x: -0.02, y: -0.09, w: 0.7, style: { font: 'Archivo Black', size: 0.075, weight: 400, color: INK }, move: { at: 150, enter: 'fade', turn: -3 } },
    { bar: INK, x: 0.03, y: 0.08, w: 0.8, h: 0.17, move: { at: 200, enter: 'slideLeft', turn: -3 } },
    { say: w('KOPI AREN', 'PALM COFFEE'), x: 0.03, y: 0.08, w: 0.8, style: { font: 'Archivo Black', size: 0.088, weight: 400 }, move: { at: 350, enter: 'fade', turn: -3 } },
  ] },
  { id: 'judul-elegan', name: w('Judul elegan', 'Elegant title'), anchor: [0.5, 0.4], parts: [
    { bar: '#f3dfb4', y: -0.15, w: 0.34, h: 0.006, move: { enter: 'wipe' } },
    { say: w('KOPI SENJA', 'KOPI SENJA'), y: -0.1, w: 0.8, style: { size: 0.034, weight: 600, color: '#f3dfb4', letterSpacing: 0.24, shadow: true }, move: { at: 200, enter: 'fade' } },
    { say: w('Sore yang pelan', 'A slow evening'), y: 0.01, w: 0.84, style: { font: 'Fraunces', size: 0.105, weight: 600, shadow: true }, move: { at: 350, enter: 'blur', ms: 700 } },
    { bar: '#f3dfb4', y: 0.12, w: 0.34, h: 0.006, move: { at: 200, enter: 'wipe' } },
  ] },
  { id: 'nomor', name: w('Nomor bagian', 'Part number'), anchor: [0.5, 0.36], parts: [
    { bar: '#c8242f', y: -0.1, w: 0.26, h: 0.26, round: 0.5, move: { enter: 'spring' } },
    { say: w('1', '1'), y: -0.1, w: 0.24, style: { font: 'Anton', size: 0.17, weight: 400, lineHeight: 1 }, move: { at: 200, enter: 'pop' } },
    { say: w('Judul bagian', 'Part title'), y: 0.1, w: 0.86, style: { size: 0.076, shadow: true, stroke: { color: '#000000', width: 0.006 } }, move: { at: 350, enter: 'slideUp' } },
  ] },
  { id: 'sebelum-sesudah', name: w('Sebelum dan sesudah', 'Before and after'), anchor: [0.5, 0.2], parts: [
    { bar: '#3f3f4d', x: -0.23, w: 0.38, h: 0.1, round: 0.5, move: { enter: 'slideRight' } },
    { say: w('Sebelum', 'Before'), x: -0.23, w: 0.36, style: { size: 0.045 }, move: { at: 120, enter: 'fade' } },
    { bar: '#1f9d61', x: 0.23, w: 0.38, h: 0.1, round: 0.5, move: { at: 200, enter: 'slideLeft' } },
    { say: w('Sesudah', 'After'), x: 0.23, w: 0.36, style: { size: 0.045 }, move: { at: 320, enter: 'fade' } },
    { bar: PAPER, w: 0.13, h: 0.13, round: 0.5, move: { at: 400, enter: 'pop' } },
    { icon: 'arrow-fat-right', name: w('Panah kanan', 'Right arrow'), size: 0.075, color: '#1f9d61', move: { at: 480, enter: 'pop' } },
  ] },
  { id: 'hitung-mundur', name: w('Hitung mundur 3, 2, 1', 'Countdown 3, 2, 1'), anchor: [0.5, 0.4], parts: [
    { bar: '#171827', w: 0.42, h: 0.42, round: 0.5, move: { enter: 'pop', opacity: 0.85 } },
    ...(['3', '2', '1'] as const).map((n, i): Part => ({ say: w(n, n), w: 0.4, style: { font: 'Anton', size: 0.26, weight: 400, color: '#ffd43b', lineHeight: 1 }, move: { at: i * 1000, enter: 'zoomOut', ms: 250 } })),
  ] },
  { id: 'penutup', name: w('Penutup', 'End card'), anchor: [0.5, 0.4], parts: [
    { bar: '#171827', w: 0.86, h: 0.56, round: 0.08, move: { enter: 'fade', opacity: 0.92 } },
    { say: w('Terima kasih!', 'Thank you!'), y: -0.15, w: 0.76, style: { font: 'Caveat Brush', size: 0.13, weight: 400, color: '#ffc857' }, move: { at: 200, enter: 'pop' } },
    { say: w('Mampir ke Kopi Senja', 'Come by Kopi Senja'), y: -0.01, w: 0.76, style: { size: 0.05 }, move: { at: 400, enter: 'fade' } },
    { bar: '#ffc857', y: 0.15, w: 0.56, h: 0.11, round: 0.5, move: { at: 600, enter: 'spring', loop: 'pulse' } },
    { say: w('Buka 08.00 - 22.00', 'Open 08.00 - 22.00'), y: 0.15, w: 0.54, style: { size: 0.042, color: '#2b1b10' }, move: { at: 700, enter: 'fade', loop: 'pulse' } },
  ] },
]

/** The thinnest side a layer has; a hairline is a thicker one, scaled down. */
const THINNEST = 0.01

/** Its numbers show one after another, not on top of each other. */
const TURNS_MS: Record<string, number> = { 'hitung-mundur': 1000 }

export const COMPONENT_GROUPS = [
  { id: 'name', looks: NAMES }, { id: 'sell', looks: SELL }, { id: 'talk', looks: TALK }, { id: 'open', looks: OPEN },
] as const satisfies readonly { id: string; looks: readonly ComponentLook[] }[]

/** The component as it goes into a video of this shape, with ids of its own. */
export function componentFrom(look: ComponentLook, ratio: VideoRatio, locale: Locale): Component {
  const { width: W, height: H } = VIDEO_SIZES[ratio]
  const unit = textUnit(W, H)
  const turn = TURNS_MS[look.id]
  const placed = ({ x = 0, y = 0, move = {} }: Part) => {
    const startMs = move.at ?? 0
    return {
      startMs, durationMs: INSIDE_MS - startMs,
      extra: {
        transform: { x: look.anchor[0] + (x * unit) / W, y: look.anchor[1] + (y * unit) / H, scale: 1, rotation: move.turn ?? 0, opacity: move.opacity ?? 1 },
        enter: move.enter ?? 'none' as const, ...(move.ms && { enterMs: move.ms }), ...(move.loop && { loop: move.loop }),
      },
    }
  }
  const overlays: Overlay[] = []
  const texts: TextItem[] = []
  // Its texts are laid out together already, so none gets out of another's way.
  const pinned = true
  for (const part of look.parts) {
    const { startMs, durationMs, extra } = placed(part)
    if ('bar' in part) {
      const [width, height] = [(part.w * unit) / W, (part.h * unit) / H]
      const scale = Math.min(1, width / THINNEST, height / THINNEST)
      overlays.push(newOverlay({ kind: 'color', color: part.bar }, startMs, durationMs, { ...extra, transform: { ...extra.transform, scale }, width: width / scale, height: height / scale, radius: ((part.round ?? 0) * unit) / W }))
    } else if ('icon' in part) {
      texts.push(newText(inLanguage(part.name, locale), startMs, durationMs, { ...extra, pinned, icon: part.icon, width: Math.max(0.05, (part.size * 1.2 * unit) / W), style: { ...plain, size: part.size, weight: 400, color: part.color, lineHeight: 1 } }))
    } else {
      const last = !turn || part === look.parts.at(-1)
      texts.push(newText(inLanguage(part.say, locale), startMs, last ? durationMs : turn, { ...extra, pinned, width: (part.w * unit) / W, style: { ...plain, ...part.style } }))
    }
  }
  return { kind: 'group', name: inLanguage(look.name, locale), trimStartMs: 0, speed: 1, volume: 1, clips: [], overlays, texts, audio: [] }
}
