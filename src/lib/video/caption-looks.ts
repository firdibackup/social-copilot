/**
 * More subtitle styles, drawn by `engine/styled.ts`. Their values come from CanCut 0.5.2 (src/ui/cards.rs), MIT License,
 * Copyright (c) 2026 Vexana Digital; the notice is in engine/fx/LICENSE-CANCUT.txt. Fonts it takes from Windows are
 * replaced by the nearest of the catalogue: Open Sans, Archivo Black, Anton, Gelasio, Inconsolata and Comic Neue.
 */
import type { Anim, StyledPreset, TextStyle } from './doc'
import type { CaptionPreset, Words } from './presets'

const plain: TextStyle = {
  font: 'Open Sans', size: 0.058, weight: 700, italic: false, uppercase: false, align: 'center', color: '#ffffff',
  stroke: null, shadow: false, box: null, lineHeight: 1.2, letterSpacing: 0,
}
const edge = (size: number, share: number, color = '#000000') => ({ color, width: size * share })
const band = (size: number, color: string, opacity: number) => ({ color, opacity, radius: size * 0.2 })

function look(id: string, name: string, en: string, preset: StyledPreset, highlight: string, style: Partial<TextStyle>, enter?: Anim, enterMs?: number): CaptionPreset {
  const words: Words = { id: name, en }
  return {
    id, name: words, hint: words,
    look: { preset, highlight, y: 0.6, wordsPerView: 4, style: { ...plain, ...style }, ...(enter ? { enter, enterMs } : {}) },
  }
}

/** The first group of the panel, our own five, is `CAPTION_PRESETS`. */
export const CAPTION_GROUPS = [
  { id: 'lines', presets: [
    look('subtitle-bersih', 'Tepi bersih', 'Clean outline', 'plain', '#ffffff', { size: 0.058, stroke: edge(0.058, 0.07) }),
    look('subtitle-kotak', 'Kotak gelap', 'Dark box', 'plain', '#ffffff', { size: 0.055, box: band(0.055, '#000000', 0.72) }),
    look('subtitle-kuning', 'Kuning', 'Yellow', 'plain', '#ffffff', { size: 0.062, color: '#ffe23c', stroke: edge(0.062, 0.09), shadow: true }),
    look('subtitle-tebal', 'Tebal sekali', 'Heavy', 'plain', '#ffffff', { size: 0.07, stroke: edge(0.07, 0.12) }),
    look('subtitle-tipis', 'Tipis', 'Thin', 'plain', '#ffffff', { size: 0.052, weight: 400, shadow: true }),
    look('subtitle-miring', 'Miring', 'Slanted', 'plain', '#ffffff', { size: 0.056, font: 'Gelasio', weight: 400, italic: true, shadow: true }),
    look('pita-putih', 'Pita putih', 'White band', 'plain', '#ffffff', { size: 0.055, color: '#141418', box: band(0.055, '#ffffff', 1) }),
    look('pita-kuning', 'Pita kuning', 'Yellow band', 'plain', '#ffffff', { size: 0.055, color: '#18160a', box: band(0.055, '#ffdc32', 1) }),
    look('pita-merah', 'Pita merah', 'Red band', 'plain', '#ffffff', { size: 0.055, box: band(0.055, '#dc2632', 1) }),
    look('pita-biru', 'Pita biru', 'Blue band', 'plain', '#ffffff', { size: 0.055, box: band(0.055, '#2060e6', 1) }),
    look('kaca-gelap', 'Kaca gelap', 'Dark glass', 'plain', '#ffffff', { size: 0.052, weight: 400, box: band(0.052, '#14161e', 0.45) }),
    look('huruf-besar', 'Huruf besar', 'All capitals', 'plain', '#ffffff', { size: 0.06, uppercase: true, stroke: edge(0.06, 0.1) }),
    look('dokumenter', 'Dokumenter', 'Documentary', 'plain', '#ffffff', { size: 0.05, weight: 400, shadow: true, letterSpacing: 0.05 }),
    look('berita', 'Berita', 'Newsroom', 'plain', '#ffffff', { size: 0.052, box: band(0.052, '#0e2454', 0.92) }),
    look('mesin-ketik-lama', 'Mesin ketik lama', 'Old typewriter', 'plain', '#ffffff', { size: 0.05, font: 'Inconsolata', weight: 400, box: band(0.05, '#000000', 0.6) }, 'typewriter', 500),
    look('hijau-layar', 'Hijau komputer', 'Computer green', 'plain', '#ffffff', { size: 0.055, font: 'Inconsolata', color: '#5aff82', glow: '#00c850' }),
    look('neon-biru-muda', 'Neon biru muda', 'Light blue neon', 'plain', '#ffffff', { size: 0.06, color: '#e6fcff', glow: '#00aaff' }),
    look('neon-ungu', 'Neon ungu', 'Purple neon', 'plain', '#ffffff', { size: 0.06, color: '#fcecff', glow: '#b43cff' }),
    look('gradasi-api', 'Gradasi api', 'Fire blend', 'plain', '#ffffff', { size: 0.066, color: '#ffe25a', stroke: edge(0.066, 0.07), gradient: '#ff461e' }),
    look('gradasi-laut', 'Gradasi laut', 'Sea blend', 'plain', '#ffffff', { size: 0.066, color: '#befff6', stroke: edge(0.066, 0.07), gradient: '#2878ff' }),
    look('gradasi-permen', 'Gradasi permen', 'Candy blend', 'plain', '#ffffff', { size: 0.066, color: '#ffdcf0', stroke: edge(0.066, 0.07, '#5a0a3c'), gradient: '#ff46aa' }),
    look('tepi-putih', 'Tepi putih', 'White edge', 'plain', '#ffffff', { size: 0.064, color: '#1e1e24', stroke: edge(0.064, 0.11, '#ffffff') }),
    look('tepi-merah-muda', 'Tepi merah muda', 'Pink edge', 'plain', '#ffffff', { size: 0.064, stroke: edge(0.064, 0.11, '#f03c8c') }),
    look('komik-lucu', 'Komik lucu', 'Funny comic', 'plain', '#ffffff', { size: 0.07, font: 'Comic Neue', color: '#ffec50', stroke: edge(0.07, 0.11) }, 'spring', 350),
    look('poster', 'Poster', 'Poster', 'plain', '#ffffff', { size: 0.08, font: 'Anton', weight: 400, uppercase: true, stroke: edge(0.08, 0.05) }),
    look('naik-halus', 'Naik halus', 'Soft rise', 'plain', '#ffffff', { size: 0.058, stroke: edge(0.058, 0.07) }, 'flyUp', 250),
    look('muncul-memantul', 'Muncul memantul', 'Bounce in', 'plain', '#ffffff', { size: 0.064, stroke: edge(0.064, 0.09) }, 'spring', 400),
  ] },
  { id: 'words', presets: [
    look('subtitle-sorot-kata', 'Sorot toska', 'Teal word', 'color', '#40e0d0', { size: 0.062, stroke: edge(0.062, 0.09) }),
    look('kotak-kata-toska', 'Kotak kata toska', 'Teal word box', 'mark', '#00aab4', { size: 0.062, stroke: edge(0.062, 0.05) }),
    look('kotak-kata-merah', 'Kotak kata merah', 'Red word box', 'mark', '#e6283c', { size: 0.062, uppercase: true }),
    look('kotak-kata-ungu', 'Kotak kata ungu', 'Purple word box', 'mark', '#7c46f0', { size: 0.062 }),
    look('kotak-kata-hijau', 'Kotak kata hijau', 'Green word box', 'mark', '#1ea050', { size: 0.062, font: 'Archivo Black', weight: 400, uppercase: true }),
    look('membesar-kuning', 'Membesar kuning', 'Growing yellow', 'grow', '#ffe23c', { size: 0.062, stroke: edge(0.062, 0.1) }),
    look('membesar-hijau', 'Membesar hijau', 'Growing green', 'grow', '#50ff78', { size: 0.066, font: 'Anton', weight: 400, uppercase: true, stroke: edge(0.066, 0.12) }),
    look('membesar-jingga', 'Membesar jingga', 'Growing orange', 'grow', '#ff8c28', { size: 0.062, stroke: edge(0.062, 0.09) }),
    look('garis-bawah-kuning', 'Garis bawah kuning', 'Yellow underline', 'underline', '#ffd632', { size: 0.06, shadow: true }),
    look('garis-bawah-merah', 'Garis bawah merah', 'Red underline', 'underline', '#ff4650', { size: 0.06, shadow: true }),
    look('karaoke-biru', 'Karaoke biru', 'Blue karaoke', 'sing', '#46aaff', { size: 0.064, stroke: edge(0.064, 0.1) }),
    look('karaoke-merah-muda', 'Karaoke merah muda', 'Pink karaoke', 'sing', '#ff5aaa', { size: 0.064, stroke: edge(0.064, 0.1, '#3c0028') }),
    look('karaoke-emas', 'Karaoke emas', 'Gold karaoke', 'sing', '#ffc83c', { size: 0.064, font: 'Gelasio', stroke: edge(0.064, 0.08) }),
    look('muncul-per-kata', 'Muncul per kata', 'Word by word', 'reveal', '#ffffff', { size: 0.062, stroke: edge(0.062, 0.08) }),
    look('muncul-berwarna', 'Muncul berwarna', 'Word by word, coloured', 'reveal', '#40e0d0', { size: 0.062, stroke: edge(0.062, 0.08) }),
    look('satu-kata-besar', 'Satu kata besar', 'One big word', 'single', '#ffffff', { size: 0.12, uppercase: true, stroke: edge(0.12, 0.1) }),
    look('satu-kata-kuning', 'Satu kata kuning', 'One yellow word', 'single', '#ffe23c', { size: 0.12, font: 'Anton', weight: 400, uppercase: true, stroke: edge(0.12, 0.12) }),
    look('satu-kata-neon', 'Satu kata neon', 'One neon word', 'single', '#e8fcff', { size: 0.11, glow: '#00a0ff' }),
    look('menyala-biru', 'Menyala biru', 'Blue light', 'shine', '#5ad2ff', { size: 0.062 }),
    look('menyala-jingga', 'Menyala jingga', 'Orange light', 'shine', '#ffaa3c', { size: 0.062 }),
    look('menyala-merah-muda', 'Menyala merah muda', 'Pink light', 'shine', '#ff78c8', { size: 0.062 }),
    look('fokus-putih', 'Fokus putih', 'White focus', 'dim', '#ffffff', { size: 0.062, shadow: true }),
    look('fokus-kuning', 'Fokus kuning', 'Yellow focus', 'dim', '#ffe23c', { size: 0.062, shadow: true }),
    look('sorot-merah', 'Sorot merah', 'Red word', 'color', '#ff5050', { size: 0.062, stroke: edge(0.062, 0.09) }),
    look('sorot-hijau', 'Sorot hijau', 'Green word', 'color', '#5aff78', { size: 0.062, uppercase: true, stroke: edge(0.062, 0.09) }),
  ] },
] as const satisfies readonly { id: string; presets: readonly CaptionPreset[] }[]
