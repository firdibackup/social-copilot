/** Small documents for the engine's tests. */
import type { Clip, TextItem, TextStyle, Transform, VideoDoc } from '../doc'

export const transform: Transform = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }

export const textStyle: TextStyle = {
  font: 'Poppins', size: 0.07, weight: 700, italic: false, uppercase: false, align: 'center', color: '#FFFFFF',
  stroke: null, shadow: true, box: null, lineHeight: 1.2, letterSpacing: 0,
}

export const clip = (id: string, over: Partial<Clip> = {}): Clip => ({
  id, media: { kind: 'color', color: '#225588' }, durationMs: 2000, fit: 'cover', focus: { x: 0.5, y: 0.5 }, zoom: 1, flipX: false,
  motion: 'none', look: { filter: 'none', brightness: 0, contrast: 0, saturation: 0 }, transition: { kind: 'none', durationMs: 500 },
  credit: '', sourceUrl: '', ...over,
})

export const text = (id: string, over: Partial<TextItem> = {}): TextItem => ({
  id, text: 'Kopi Senja', startMs: 0, durationMs: 2000, transform, keyframes: [], enter: 'none', exit: 'none', width: 0.8, style: textStyle, ...over,
})

export const doc = (over: Partial<VideoDoc> = {}): VideoDoc => ({
  version: 1, ratio: '9:16', background: '#000000', clips: [], overlays: [], texts: [], audio: [],
  captions: { on: false, words: [], preset: 'clean', style: textStyle, highlight: '#FFD400', y: 0.78, wordsPerView: 4 },
  ...over,
})
