/** Ready palettes and font pairs the onboarding offers beside the colours read from Instagram (Buat offers the palettes too). Pure. */
import type { BrandColor, ColorRole } from './brand-options'
import type { CuratedFontName } from './design-styles'
import { PALETTE_LIBRARY, type PaletteGroup } from './palette-library'

export interface PalettePreset {
  id: string
  colors: Partial<Record<ColorRole, string>>
  /** Library palettes only: their group in the dialog and their number in it, which names them ("Alami 3"). */
  group?: PaletteGroup
  number?: number
}

/**
 * Popular palettes of Color Hunt (colorhunt.co, sorted by likes, read 2026-12-22), the four colours of each given a
 * role by hand: the light one is Latar (the darkest for the two dark ones), a dark one Teks (#111111 or white when
 * the palette has none that reads), the colour it is known for Utama. Names are in brand.json (palettes), shared by the onboarding and Buat.
 */
export const PALETTE_PRESETS = [
  { id: 'biruKlasik', colors: { utama: '#3f72af', sekunder: '#dbe2ef', latar: '#f9f7f7', teks: '#112d4e' } },
  { id: 'lavender', colors: { utama: '#424874', sekunder: '#a6b1e1', aksen: '#dcd6f7', latar: '#f4eeff', teks: '#111111' } },
  { id: 'lautMalam', colors: { utama: '#3282b8', sekunder: '#0f4c75', latar: '#1b262c', teks: '#bbe1fa' } },
  { id: 'toscaPink', colors: { utama: '#fc5185', sekunder: '#3fc1c9', latar: '#f5f5f5', teks: '#364f6b' } },
  { id: 'merahMuda', colors: { utama: '#d14d72', sekunder: '#ffabab', aksen: '#fcc8d1', latar: '#fef2f4', teks: '#111111' } },
  { id: 'popCeria', colors: { utama: '#ff165d', sekunder: '#3ec1d3', aksen: '#ff9a00', latar: '#f6f7d7', teks: '#111111' } },
  { id: 'abuModern', colors: { utama: '#f05454', sekunder: '#30475e', latar: '#dddddd', teks: '#222831' } },
  { id: 'navyKrem', colors: { utama: '#102c57', sekunder: '#dac0a3', aksen: '#eadbc8', latar: '#f8f0e5', teks: '#111111' } },
  { id: 'terakota', colors: { utama: '#a64b2a', sekunder: '#8e3200', aksen: '#d7a86e', latar: '#ffebc1', teks: '#111111' } },
  { id: 'merahBerani', colors: { utama: '#ce1212', sekunder: '#810000', latar: '#eeebdd', teks: '#1b1717' } },
  { id: 'peachHangat', colors: { utama: '#e74646', sekunder: '#fa9884', aksen: '#ffe5ca', latar: '#fff3e2', teks: '#111111' } },
  { id: 'hijauSage', colors: { utama: '#1c6758', sekunder: '#3d8361', aksen: '#d6cda4', latar: '#eef2e6', teks: '#111111' } },
  { id: 'oranyeCeria', colors: { utama: '#ff6000', sekunder: '#ffa559', latar: '#ffe6c7', teks: '#454545' } },
  { id: 'biruSegar', colors: { utama: '#07689f', sekunder: '#a2d5f2', aksen: '#ff7e67', latar: '#fafafa', teks: '#111111' } },
  { id: 'unguMalam', colors: { utama: '#865dff', sekunder: '#e384ff', aksen: '#ffa3fd', latar: '#191825', teks: '#ffffff' } },
  { id: 'hijauBotol', colors: { utama: '#004225', sekunder: '#ffcf9d', aksen: '#ffb000', latar: '#f5f5dc', teks: '#111111' } },
] as const satisfies readonly PalettePreset[]

const ROLE_ORDER: readonly ColorRole[] = ['utama', 'sekunder', 'aksen', 'latar', 'teks']

/** Every palette the owner can pick: the 16 named ones first, then the library of the "Lihat semua" dialog. */
export const ALL_PALETTES: readonly PalettePreset[] = (() => {
  const counts = new Map<PaletteGroup, number>()
  const library = PALETTE_LIBRARY.map(([id, group, ...hexes]): PalettePreset => {
    const number = (counts.get(group) ?? 0) + 1
    counts.set(group, number)
    const colors = Object.fromEntries(ROLE_ORDER.flatMap((role, index) => (hexes[index] ? [[role, hexes[index]]] : [])))
    return { id, colors, group, number }
  })
  return [...PALETTE_PRESETS, ...library]
})()

/** What Buat and the onboarding show before the dialog: the first named palettes, the picked one always among them. */
export function paletteShortlist(picked: string | null | undefined, count: number): readonly PalettePreset[] {
  const first = PALETTE_PRESETS.slice(0, count)
  const preset = palettePreset(picked)
  return !preset || first.some((item) => item.id === preset.id) ? first : [preset, ...first.slice(0, count - 1)]
}

/** A preset as brand kit colours, in role order. */
export const presetColors = (preset: PalettePreset): BrandColor[] =>
  ROLE_ORDER.flatMap((role) => (preset.colors[role] ? [{ hex: preset.colors[role], role }] : []))

/** The preset with this id; anything else (an old or forged id) is none. */
export const palettePreset = (id: unknown): PalettePreset | undefined => ALL_PALETTES.find((preset) => preset.id === id)

/** A post's colours: the palette picked for it in Buat, else the brand kit's. */
export function postColors(palette: string | null | undefined, kit: readonly BrandColor[]): readonly BrandColor[] {
  const preset = palettePreset(palette)
  return preset ? presetColors(preset) : kit
}

/** The preset these colours are, if any. */
export function presetOf(colors: readonly BrandColor[]): PalettePreset | undefined {
  const key = (list: readonly BrandColor[]) => list.map((color) => `${color.role}${color.hex.toLowerCase()}`).sort().join()
  const wanted = key(colors)
  return ALL_PALETTES.find((preset) => key(presetColors(preset)) === wanted)
}

export interface FontPair {
  id: string
  heading: CuratedFontName
  body: CuratedFontName
}

/**
 * Heading and body pairs from the curated fonts (the image model draws them well), the most used on Google Fonts
 * first (google-fonts.json is in its popularity order). Names are in onboarding.json (flow.look.fonts).
 */
export const FONT_PAIRS = [
  { id: 'modern', heading: 'Poppins', body: 'Inter' },
  { id: 'korporat', heading: 'Montserrat', body: 'Open Sans' },
  { id: 'elegan', heading: 'Playfair Display', body: 'Lato' },
  { id: 'tepercaya', heading: 'Merriweather', body: 'Roboto' },
  { id: 'lokal', heading: 'Plus Jakarta Sans', body: 'DM Sans' },
  { id: 'ceria', heading: 'Outfit', body: 'Nunito Sans' },
  { id: 'editorial', heading: 'DM Serif Display', body: 'DM Sans' },
  { id: 'tech', heading: 'Space Grotesk', body: 'Inter' },
] as const satisfies readonly FontPair[]
