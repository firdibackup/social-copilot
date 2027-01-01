/**
 * The 118 ready colour looks, as recipes. Each is worked out into a colour table by `grade.ts`.
 *
 * Ported from CanCut v0.5.2 (`src/look.rs`), which was published under the MIT licence:
 *
 * Copyright (c) 2026 Vexana Digital
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
 * rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
 * Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
 * WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
 * COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
 * OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 *
 * Later versions of CanCut are under the GPL: nothing may be copied from those.
 */

export type Rgb = readonly [number, number, number]
export const GRADE_GROUPS = ['natural', 'portrait', 'food', 'landscape', 'cinema', 'retro', 'night', 'mood', 'mono', 'style'] as const
export type GradeGroup = (typeof GRADE_GROUPS)[number]

export interface Recipe {
  id: string
  name: { id: string; en: string }
  group: GradeGroup
  saturation: number
  contrast: number
  /** Lifted blacks. */
  fade: number
  /** Warm above 0, cool below. */
  warm: number
  gamma: number
  /** Colour added to the dark parts, and to the light ones. */
  shade: Rgb
  light: Rgb
  /** Dark to light becomes a run between these two colours. */
  duo?: readonly [Rgb, Rgb]
  /** Leaves turn pink, as on infrared film. */
  leaf?: true
}

const r = (
  id: string, name: string, en: string, group: GradeGroup, [saturation, contrast, fade, warm, gamma]: readonly [number, number, number, number, number],
  shade: Rgb, light: Rgb, extra?: Pick<Recipe, 'duo' | 'leaf'>,
): Recipe => ({ id, name: { id: name, en }, group, saturation, contrast, fade, warm, gamma, shade, light, ...extra })

export const RECIPES: readonly Recipe[] = [
  r('cerah', 'Cerah', 'Bright', 'natural', [1.12, 1.04, 0, 0.02, 0.88], [0, 0, 0], [0, 0, 0]),
  r('bersih', 'Bersih', 'Clean', 'natural', [1.05, 1.08, 0, -0.03, 0.92], [0, 0, 0], [0, 0, 0]),
  r('lembut', 'Lembut', 'Soft', 'natural', [0.92, 0.9, 0.03, 0.02, 0.92], [0, 0, 0], [0.02, 0.01, 0]),
  r('segar', 'Segar', 'Fresh', 'natural', [1.25, 1.05, 0, -0.02, 0.94], [0, 0.01, 0.01], [0, 0, 0]),
  r('pagi', 'Pagi', 'Morning', 'natural', [1.05, 0.97, 0.02, 0.07, 0.9], [0, 0, 0], [0.04, 0.02, -0.02]),
  r('sinema', 'Sinema', 'Cinema', 'cinema', [1.05, 1.14, 0, 0, 1.02], [-0.03, 0.02, 0.05], [0.06, 0.02, -0.05]),
  r('biru_malam', 'Biru malam', 'Night blue', 'cinema', [0.8, 1.12, 0, -0.1, 1.12], [-0.03, 0, 0.07], [-0.02, 0, 0.03]),
  r('drama', 'Drama', 'Drama', 'cinema', [0.72, 1.32, 0, 0, 1.04], [0, 0, 0], [0, 0, 0]),
  r('hijau_kota', 'Hijau kota', 'City green', 'cinema', [0.88, 1.12, 0.01, -0.02, 1.02], [-0.02, 0.05, 0.02], [0.02, 0.03, -0.03]),
  r('gurun', 'Gurun', 'Desert', 'cinema', [0.92, 1.1, 0.01, 0.12, 0.98], [0.02, 0, -0.02], [0.05, 0.02, -0.06]),
  r('perak', 'Perak', 'Silver', 'cinema', [0.4, 1.28, 0, -0.02, 1], [0, 0, 0], [0, 0, 0]),
  r('film_hangat', 'Film hangat', 'Warm film', 'retro', [0.92, 0.94, 0.06, 0.09, 0.95], [0.03, 0.01, 0.02], [0.03, 0.02, -0.05]),
  r('film_dingin', 'Film dingin', 'Cool film', 'retro', [0.88, 0.94, 0.06, -0.06, 0.95], [0, 0.02, 0.05], [0, 0.02, 0]),
  r('pudar', 'Pudar', 'Faded', 'retro', [0.72, 0.82, 0.12, 0.02, 0.94], [0.01, 0.01, 0.03], [0, 0, 0]),
  r('tujuh_puluhan', 'Tujuh puluhan', 'Seventies', 'retro', [0.95, 0.95, 0.07, 0.16, 0.98], [0.05, 0.01, -0.02], [0.04, 0.02, -0.08]),
  r('instan', 'Kamera instan', 'Instant', 'retro', [0.85, 1.02, 0.08, 0.04, 0.92], [0, 0.03, 0.05], [0.05, 0.04, -0.03]),
  r('sepia', 'Sepia', 'Sepia', 'retro', [0, 1, 0.04, 0, 0.95], [0.05, 0.01, -0.04], [0.06, 0.01, -0.09]),
  r('mono', 'Hitam putih', 'Mono', 'mono', [0, 1.08, 0, 0, 1], [0, 0, 0], [0, 0, 0]),
  r('mono_keras', 'Mono keras', 'Hard mono', 'mono', [0, 1.45, 0, 0, 1.02], [0, 0, 0], [0, 0, 0]),
  r('mono_lembut', 'Mono lembut', 'Soft mono', 'mono', [0, 0.85, 0.07, 0, 0.92], [0, 0, 0], [0, 0, 0]),
  r('mono_biru', 'Mono biru', 'Blue mono', 'mono', [0, 1.05, 0.02, 0, 1], [-0.03, 0, 0.07], [-0.02, 0, 0.03]),
  r('lezat', 'Lezat', 'Tasty', 'food', [1.32, 1.05, 0, 0.08, 0.9], [0, 0, 0], [0.03, 0.01, -0.02]),
  r('manis', 'Manis', 'Sweet', 'food', [1.15, 0.96, 0.02, 0.05, 0.86], [0.02, 0, 0.01], [0.03, 0, 0.01]),
  r('renyah', 'Renyah', 'Crisp', 'food', [1.18, 1.16, 0, 0.05, 0.96], [0, 0, 0], [0, 0, 0]),
  r('senja', 'Senja', 'Dusk', 'mood', [1.12, 1.03, 0.01, 0.12, 0.97], [0.04, 0, 0.05], [0.07, 0.01, -0.05]),
  r('neon', 'Neon', 'Neon', 'mood', [1.35, 1.15, 0, -0.03, 1.02], [0.03, -0.02, 0.09], [0.04, -0.02, 0.05]),
  r('mimpi', 'Mimpi', 'Dream', 'mood', [0.95, 0.88, 0.06, 0.03, 0.86], [0.04, 0.01, 0.06], [0.03, 0, 0.03]),
  r('hutan', 'Hutan', 'Forest', 'mood', [0.95, 1.06, 0.02, -0.02, 1], [-0.01, 0.04, 0], [0.01, 0.03, -0.03]),
  r('sejuk', 'Sejuk', 'Cool', 'natural', [1.02, 1.02, 0, -0.06, 0.9], [0, 0.01, 0.03], [-0.01, 0, 0.02]),
  r('tenang', 'Tenang', 'Calm', 'natural', [0.82, 0.95, 0.03, 0, 0.92], [0, 0.01, 0.02], [0.01, 0.01, 0]),
  r('embun', 'Embun', 'Dew', 'natural', [0.96, 0.9, 0.05, -0.04, 0.86], [0, 0.02, 0.03], [0, 0.02, 0.01]),
  r('madu', 'Madu', 'Honey', 'natural', [1.08, 1, 0.01, 0.1, 0.9], [0.02, 0.01, -0.01], [0.04, 0.03, -0.03]),
  r('jernih', 'Jernih', 'Clear', 'natural', [1.15, 1.16, 0, -0.01, 0.98], [0, 0, 0.01], [0, 0, 0]),
  r('teduh', 'Teduh', 'Shade', 'natural', [0.88, 1.04, 0.02, 0.03, 1.06], [0.01, 0.01, 0], [0.01, 0.01, -0.02]),
  r('porselen', 'Porselen', 'Porcelain', 'portrait', [0.86, 0.93, 0.02, 0.01, 0.8], [0.01, 0, 0.01], [0.02, 0.01, 0.01]),
  r('merona', 'Merona', 'Blush', 'portrait', [1.04, 0.95, 0.02, 0.04, 0.86], [0.03, 0, 0.01], [0.04, 0.005, 0.02]),
  r('sawo_matang', 'Sawo matang', 'Tan', 'portrait', [1.06, 1.07, 0, 0.08, 0.96], [0.02, 0.005, -0.01], [0.03, 0.02, -0.02]),
  r('studio', 'Studio', 'Studio', 'portrait', [0.96, 1.14, 0, 0, 0.9], [0, 0, 0.01], [0.01, 0.01, 0.01]),
  r('susu', 'Susu', 'Milk', 'portrait', [0.8, 0.86, 0.06, 0.03, 0.82], [0.02, 0.01, 0.01], [0.02, 0.02, 0.01]),
  r('persik', 'Persik', 'Peach', 'portrait', [1.06, 0.92, 0.03, 0.07, 0.86], [0.04, 0.01, 0], [0.05, 0.02, -0.01]),
  r('mawar', 'Mawar', 'Rose', 'portrait', [0.94, 0.97, 0.03, 0.02, 0.92], [0.04, -0.01, 0.03], [0.04, -0.01, 0.02]),
  r('natural_matte', 'Matte halus', 'Soft matte', 'portrait', [0.84, 0.9, 0.08, 0.02, 0.96], [0.01, 0.01, 0.01], [0, 0, 0]),
  r('lembah', 'Lembah', 'Valley', 'landscape', [1.18, 1.1, 0, 0.02, 0.98], [0, 0.03, 0.01], [0.02, 0.02, -0.03]),
  r('samudra', 'Samudra', 'Ocean', 'landscape', [1.16, 1.08, 0, -0.07, 0.96], [-0.03, 0.01, 0.05], [-0.02, 0.02, 0.03]),
  r('langit_biru', 'Langit biru', 'Blue sky', 'landscape', [1.22, 1.04, 0, -0.05, 0.9], [0, 0.01, 0.03], [-0.02, 0, 0.04]),
  r('tropis', 'Tropis', 'Tropical', 'landscape', [1.34, 1.08, 0, 0.03, 0.92], [0, 0.03, 0.04], [0.03, 0.02, -0.04]),
  r('musim_gugur', 'Musim gugur', 'Autumn', 'landscape', [1.08, 1.08, 0.01, 0.13, 1], [0.04, 0, -0.03], [0.05, 0.01, -0.06]),
  r('salju', 'Salju', 'Snow', 'landscape', [0.7, 1.03, 0.02, -0.08, 0.82], [0, 0.01, 0.04], [0, 0.01, 0.03]),
  r('fajar', 'Fajar', 'Dawn', 'landscape', [1.06, 0.96, 0.03, 0.05, 0.92], [0.05, 0, 0.06], [0.06, 0.03, -0.02]),
  r('sabana', 'Sabana', 'Savanna', 'landscape', [0.96, 1.12, 0.01, 0.1, 0.95], [0.02, 0.02, -0.03], [0.05, 0.04, -0.05]),
  r('kabut_gunung', 'Kabut gunung', 'Mountain mist', 'landscape', [0.66, 0.84, 0.08, -0.03, 0.92], [0, 0.02, 0.03], [0, 0.01, 0.02]),
  r('zamrud', 'Zamrud', 'Emerald', 'landscape', [1.12, 1.1, 0, -0.03, 1.02], [-0.03, 0.05, 0.03], [-0.01, 0.03, 0]),
  r('jingga_toska', 'Jingga toska', 'Orange teal', 'cinema', [1.14, 1.16, 0, 0.03, 1], [-0.06, 0.03, 0.08], [0.09, 0.02, -0.08]),
  r('layar_lebar', 'Layar lebar', 'Widescreen', 'cinema', [0.86, 1.18, 0.02, 0.02, 1.04], [-0.01, 0.01, 0.03], [0.03, 0.02, -0.02]),
  r('noir_modern', 'Noir modern', 'Modern noir', 'cinema', [0.5, 1.34, 0, -0.04, 1.1], [-0.01, 0, 0.03], [0, 0, 0.01]),
  r('aksi', 'Aksi', 'Action', 'cinema', [0.78, 1.38, 0, -0.02, 0.98], [-0.02, 0.01, 0.03], [0.02, 0.02, -0.01]),
  r('fiksi_ilmiah', 'Fiksi ilmiah', 'Sci-fi', 'cinema', [0.82, 1.16, 0.01, -0.09, 1.02], [-0.05, 0.03, 0.08], [-0.03, 0.03, 0.04]),
  r('epik', 'Epik', 'Epic', 'cinema', [0.9, 1.24, 0, 0.06, 1.05], [0, -0.01, 0.02], [0.05, 0.03, -0.03]),
  r('romansa', 'Romansa', 'Romance', 'cinema', [0.98, 0.98, 0.04, 0.06, 0.94], [0.04, -0.01, 0.04], [0.05, 0.01, 0]),
  r('distopia', 'Distopia', 'Dystopia', 'cinema', [0.55, 1.2, 0.02, 0.04, 1.08], [0, 0.02, -0.01], [0.03, 0.03, -0.04]),
  r('bayangan_ungu', 'Bayangan ungu', 'Violet shadows', 'cinema', [0.95, 1.12, 0.01, 0, 1.02], [0.05, -0.02, 0.09], [0.04, 0.03, -0.04]),
  r('barat_liar', 'Barat liar', 'Wild west', 'cinema', [0.75, 1.18, 0.03, 0.14, 0.98], [0.03, 0.01, -0.03], [0.05, 0.03, -0.07]),
  r('musim_dingin', 'Musim dingin', 'Winter', 'cinema', [0.62, 1.12, 0.01, -0.1, 0.96], [-0.02, 0.01, 0.05], [-0.02, 0.01, 0.04]),
  r('emas_hitam', 'Emas hitam', 'Black gold', 'cinema', [0.62, 1.3, 0, 0.08, 1.06], [0, 0, 0], [0.08, 0.04, -0.06]),
  r('polaroid_lama', 'Foto kilat', 'Flash photo', 'retro', [0.9, 0.98, 0.09, 0.02, 0.88], [0.02, 0.04, 0.06], [0.06, 0.05, -0.05]),
  r('delapan_puluhan', 'Delapan puluhan', 'Eighties', 'retro', [1.18, 1.02, 0.05, 0.02, 0.94], [0.06, -0.01, 0.08], [0.04, 0, 0.02]),
  r('sembilan_puluhan', 'Sembilan puluhan', 'Nineties', 'retro', [0.94, 1.06, 0.05, 0.04, 0.96], [0, 0.04, 0.02], [0.04, 0.03, -0.03]),
  r('kaset', 'Kaset', 'Cassette', 'retro', [0.8, 0.92, 0.08, -0.02, 0.96], [0.02, 0, 0.07], [0.02, 0.02, 0.02]),
  r('koran_lama', 'Koran lama', 'Old newspaper', 'retro', [0.12, 1.06, 0.07, 0.05, 0.96], [0.03, 0.02, -0.01], [0.04, 0.02, -0.05]),
  r('kebun_teh', 'Kebun teh', 'Tea garden', 'retro', [0.84, 0.96, 0.05, 0.03, 0.96], [0, 0.05, 0], [0.02, 0.04, -0.05]),
  r('album_keluarga', 'Album keluarga', 'Family album', 'retro', [0.86, 0.92, 0.08, 0.1, 0.9], [0.05, 0.02, 0.02], [0.04, 0.02, -0.04]),
  r('negatif_lawas', 'Cuci silang', 'Cross process', 'retro', [1.2, 1.18, 0.02, 0, 0.98], [-0.04, 0, 0.1], [0.05, 0.07, -0.1]),
  r('karamel', 'Karamel', 'Caramel', 'retro', [0.7, 1.02, 0.05, 0.15, 1], [0.04, 0.02, -0.02], [0.04, 0.02, -0.05]),
  r('disposable', 'Kamera sekali pakai', 'Disposable camera', 'retro', [1.12, 1.12, 0.04, 0.05, 0.86], [0, 0.03, 0.04], [0.05, 0.04, -0.02]),
  r('lampu_jalan', 'Lampu jalan', 'Street light', 'night', [0.96, 1.14, 0, 0.12, 1.06], [0, 0, 0.05], [0.08, 0.03, -0.08]),
  r('kota_malam', 'Kota malam', 'City night', 'night', [1.12, 1.18, 0, -0.05, 1.04], [-0.02, 0, 0.08], [0.05, 0.01, 0]),
  r('tengah_malam', 'Tengah malam', 'Midnight', 'night', [0.72, 1.14, 0, -0.12, 1.22], [-0.02, 0, 0.06], [-0.03, 0, 0.04]),
  r('siber', 'Siber', 'Cyber', 'night', [1.3, 1.2, 0, -0.04, 1.04], [0.02, -0.03, 0.12], [0.08, -0.03, 0.06]),
  r('bulan_purnama', 'Bulan purnama', 'Full moon', 'night', [0.45, 1.1, 0.02, -0.07, 1.06], [-0.01, 0.01, 0.06], [0, 0.01, 0.03]),
  r('pasar_malam', 'Pasar malam', 'Night market', 'night', [1.26, 1.1, 0.01, 0.08, 0.96], [0.04, 0, 0.04], [0.06, 0.02, -0.04]),
  r('bioskop_malam', 'Lorong gelap', 'Dark hallway', 'night', [0.7, 1.26, 0, 0, 1.24], [-0.01, 0.02, 0.02], [0.02, 0.03, -0.02]),
  r('terang_malam', 'Terang malam', 'Bright night', 'night', [1.02, 1.02, 0, -0.02, 0.72], [0, 0, 0.02], [0, 0, 0]),
  r('mono_hangat', 'Mono hangat', 'Warm mono', 'mono', [0, 1.06, 0.02, 0, 0.98], [0.03, 0.01, -0.02], [0.03, 0.01, -0.03]),
  r('mono_perak', 'Mono perak', 'Silver mono', 'mono', [0, 1.24, 0.03, 0, 0.86], [0, 0, 0.01], [0.01, 0.01, 0.02]),
  r('mono_malam', 'Mono malam', 'Night mono', 'mono', [0, 1.2, 0, 0, 1.3], [0, 0, 0.02], [0, 0, 0]),
  r('mono_kabut', 'Mono kabut', 'Misty mono', 'mono', [0, 0.7, 0.14, 0, 0.9], [0, 0, 0.01], [0, 0, 0]),
  r('mono_hijau', 'Mono hijau', 'Green mono', 'mono', [0, 1.08, 0.02, 0, 1], [-0.02, 0.05, 0], [-0.02, 0.03, -0.02]),
  r('mono_ungu', 'Mono ungu', 'Violet mono', 'mono', [0, 1.06, 0.03, 0, 0.98], [0.04, -0.01, 0.08], [0.02, 0, 0.03]),
  r('hampir_mono', 'Hampir mono', 'Almost mono', 'mono', [0.25, 1.12, 0.02, 0, 0.98], [0, 0, 0], [0, 0, 0]),
  r('gurih', 'Gurih', 'Savoury', 'food', [1.22, 1.1, 0, 0.1, 0.94], [0.02, 0.01, -0.02], [0.04, 0.02, -0.03]),
  r('kopi', 'Kopi', 'Coffee', 'food', [0.82, 1.1, 0.02, 0.12, 1.02], [0.03, 0.01, -0.02], [0.03, 0.01, -0.03]),
  r('buah_segar', 'Buah segar', 'Fresh fruit', 'food', [1.42, 1.04, 0, 0, 0.9], [0, 0.01, 0], [0.01, 0.02, -0.01]),
  r('sushi', 'Bersih dingin', 'Cool clean', 'food', [1.1, 1.1, 0, -0.04, 0.86], [0, 0.01, 0.01], [0, 0.01, 0.01]),
  r('panggang', 'Panggang', 'Grilled', 'food', [1.14, 1.2, 0, 0.11, 1.04], [0.03, 0, -0.02], [0.05, 0.01, -0.04]),
  r('es_krim', 'Es krim', 'Ice cream', 'food', [1.12, 0.88, 0.05, 0.01, 0.82], [0.03, 0.01, 0.04], [0.03, 0.01, 0.02]),
  r('piknik', 'Piknik', 'Picnic', 'food', [1.2, 1, 0.02, 0.05, 0.88], [0.01, 0.03, 0], [0.03, 0.03, -0.03]),
  r('badai', 'Badai', 'Storm', 'mood', [0.58, 1.22, 0, -0.05, 1.12], [-0.01, 0.01, 0.04], [-0.01, 0.01, 0.02]),
  r('musim_semi', 'Musim semi', 'Spring', 'mood', [1.14, 0.94, 0.03, 0.02, 0.86], [0.02, 0.03, 0.02], [0.04, 0.02, 0.01]),
  r('rindu', 'Rindu', 'Longing', 'mood', [0.68, 0.92, 0.07, 0.05, 0.96], [0.03, 0.01, 0.03], [0.03, 0.01, -0.01]),
  r('hening', 'Hening', 'Silence', 'mood', [0.6, 0.9, 0.05, -0.04, 0.98], [0, 0.02, 0.03], [0, 0.01, 0.01]),
  r('pesta', 'Pesta', 'Party', 'mood', [1.4, 1.14, 0, 0.02, 0.94], [0.05, -0.02, 0.07], [0.05, 0, 0]),
  r('magis', 'Magis', 'Magic', 'mood', [1.08, 1, 0.04, -0.03, 0.94], [0.03, 0, 0.1], [0.02, 0.03, 0.05]),
  r('dongeng', 'Dongeng', 'Fairy tale', 'mood', [1.16, 0.92, 0.05, 0.04, 0.88], [0.02, 0.03, 0.07], [0.06, 0.03, -0.01]),
  r('gersang', 'Gersang', 'Arid', 'mood', [0.64, 1.14, 0.03, 0.09, 0.94], [0.01, 0.01, -0.01], [0.04, 0.03, -0.04]),
  r('inframerah', 'Inframerah', 'Infrared', 'style', [0.9, 1.08, 0.02, 0.02, 0.92], [0.05, -0.03, 0.03], [0.05, -0.02, 0.02], { leaf: true }),
  r('permen', 'Permen', 'Candy', 'style', [1.5, 0.96, 0.02, 0, 0.86], [0.04, 0, 0.06], [0.03, 0, 0.03]),
  r('asam', 'Asam', 'Acid', 'style', [1.3, 1.2, 0, 0, 0.96], [-0.04, 0.05, 0], [0.03, 0.07, -0.12]),
  r('logam', 'Logam', 'Metal', 'style', [0.3, 1.42, 0.01, -0.03, 0.96], [0, 0.01, 0.03], [0.01, 0.01, 0.02]),
  r('bubur_warna', 'Pastel', 'Pastel', 'style', [0.86, 0.74, 0.13, 0.01, 0.82], [0.03, 0.01, 0.05], [0.02, 0.01, 0.01]),
  r('elektrik', 'Elektrik', 'Electric', 'style', [1.6, 1.22, 0, -0.02, 1], [0.02, -0.02, 0.09], [0.02, 0.01, 0.02]),
  r('duo_ungu_emas', 'Ungu emas', 'Violet gold', 'style', [0, 1.1, 0, 0, 0.95], [0, 0, 0], [0, 0, 0], { duo: [[0.13, 0.04, 0.36], [1, 0.8, 0.42]] }),
  r('duo_biru_merah_muda', 'Biru merah muda', 'Blue pink', 'style', [0, 1.1, 0, 0, 0.95], [0, 0, 0], [0, 0, 0], { duo: [[0.04, 0.1, 0.42], [1, 0.66, 0.8]] }),
  r('duo_hijau_krem', 'Hijau krem', 'Green cream', 'style', [0, 1.1, 0, 0, 0.95], [0, 0, 0], [0, 0, 0], { duo: [[0.02, 0.2, 0.18], [0.98, 0.94, 0.78]] }),
  r('duo_merah', 'Merah tua', 'Dark red', 'style', [0, 1.1, 0, 0, 0.95], [0, 0, 0], [0, 0, 0], { duo: [[0.16, 0, 0.03], [1, 0.74, 0.66]] }),
  r('duo_toska_jingga', 'Toska jingga', 'Teal orange', 'style', [0, 1.1, 0, 0, 0.95], [0, 0, 0], [0, 0, 0], { duo: [[0, 0.2, 0.27], [1, 0.72, 0.4]] }),
  r('duo_api', 'Api', 'Fire', 'style', [0, 1.1, 0, 0, 0.95], [0, 0, 0], [0, 0, 0], { duo: [[0.12, 0, 0], [1, 0.86, 0.2]] }),
  r('duo_lautan', 'Lautan', 'Ocean duo', 'style', [0, 1.1, 0, 0, 0.95], [0, 0, 0], [0, 0, 0], { duo: [[0, 0.05, 0.2], [0.62, 1, 0.94]] }),
  r('duo_magenta', 'Magenta', 'Magenta', 'style', [0, 1.1, 0, 0, 0.95], [0, 0, 0], [0, 0, 0], { duo: [[0.1, 0, 0.24], [1, 0.5, 0.86]] }),
]
