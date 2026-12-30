/**
 * Fills VIDEO_FONT_DIR while installing the video worker, so nobody waits for a font during their render and a render
 * still works while Google Fonts is down: the Noto families for emoji and other writing systems (about 70 MB), and the
 * fonts of the ready-made looks. Another font from the catalogue is still fetched once, at its first use.
 * Files that are there already are kept.
 *
 *   VIDEO_FONT_DIR=... node --conditions=react-server --import tsx scripts/video-fonts.ts
 */
import type { VideoDoc } from '../src/lib/video/doc'
import { CAPTION_GROUPS } from '../src/lib/video/caption-looks'
import { loadDocFonts } from '../src/lib/video/engine/node/fonts'
import { FALLBACK_FONT } from '../src/lib/video/engine/text'
import { CAPTION_PRESETS, TEXT_PRESETS } from '../src/lib/video/presets'
import { TEXT_GROUPS } from '../src/lib/video/text-looks'

/** One text per family, because Japanese, Chinese and Korean are told apart by the rest of the text. */
const SAMPLES = ['Carousely', '😀', 'Привет', 'مرحبا', 'こんにちは', '你好', '안녕', '☥', '♜']

const dir = process.env.VIDEO_FONT_DIR
if (!dir) throw new Error('VIDEO_FONT_DIR belum diisi: tanpa folder tetap, huruf hilang saat server mulai ulang.')

const texted = [...TEXT_PRESETS, ...TEXT_GROUPS.flatMap(({ presets }) => presets)].map(({ style }) => style)
const said = [...CAPTION_PRESETS, ...CAPTION_GROUPS.flatMap(({ presets }) => presets)].map(({ look }) => look.style)
const looks = [...new Map([...texted, ...said].map((style) => [`${style.font}:${style.weight}`, style])).values()]
const styles = [...looks, ...[400, 600, 700, 800].map((weight) => ({ ...looks[0], font: FALLBACK_FONT, weight }))]
const texts = styles.flatMap((style, index) => (index < looks.length ? SAMPLES.slice(0, 1) : SAMPLES).map((text) => ({ text, style })))
void loadDocFonts({ texts, captions: { on: false } } as unknown as VideoDoc, dir).then(() => console.log(`Huruf video siap di ${dir}.`))
