import { describe, expect, it } from 'vitest'
import { CAPTION_GROUPS } from './caption-looks'
import { emptyDoc, newOverlay, newText } from './defaults'
import { BUBBLES, LOOPS, WORD_FX, type VideoDoc } from './doc'
import { ICON_IDS } from './engine/icons'
import { CAPTION_PRESETS, SUPER_PRESETS, TEXT_PRESETS, textFromPreset, withLook } from './presets'
import { STICKER_GROUPS } from './stickers'
import { TEXT_GROUPS } from './text-looks'
import { ANIMS, parseVideoDoc } from './validate'
import { stickerLook } from '@/app/(app)/video/[id]/tile-docs'

const saved = (doc: VideoDoc) => parseVideoDoc(JSON.parse(JSON.stringify(doc)))
const asStored = (doc: VideoDoc) => JSON.parse(JSON.stringify(doc))
const texts = [...TEXT_PRESETS, ...TEXT_GROUPS.flatMap((group): readonly (typeof TEXT_PRESETS)[number][] => group.presets)]
const captions = [...CAPTION_PRESETS, ...SUPER_PRESETS, ...CAPTION_GROUPS.flatMap(({ presets }) => presets)]
const stickers = STICKER_GROUPS.flatMap((group) => [...group.stickers])

describe('the ready-made looks', () => {
  it('has 52 more subtitle styles, each with a name of its own', () => {
    expect(CAPTION_GROUPS.flatMap(({ presets }) => presets)).toHaveLength(52)
    for (const ids of [captions.map(({ id }) => id), texts.map(({ id }) => id), stickers.map(({ name }) => name.id)]) expect(new Set(ids).size).toBe(ids.length)
  })

  it('is stored exactly as it was picked', () => {
    for (const { look } of captions) {
      const doc = { ...emptyDoc(), captions: withLook(emptyDoc().captions, look) }
      expect(saved(doc)).toEqual(asStored(doc))
    }
    for (const preset of texts) {
      const { y, ...look } = textFromPreset(preset)
      const doc = { ...emptyDoc(), texts: [newText(preset.sample.id, 0, 3000, { ...look, transform: { x: 0.5, y, scale: 1, rotation: 0, opacity: 1 } })] }
      expect(saved(doc), preset.id).toEqual(asStored(doc))
    }
    for (const sticker of stickers) {
      const { text, ...look } = stickerLook(sticker, 'id')
      const doc = { ...emptyDoc(), texts: [newText(text, 0, 3000, look)] }
      expect(saved(doc), sticker.name.id).toEqual(asStored(doc))
    }
  })

  it('leaves nothing of the look before it', () => {
    const moving = CAPTION_GROUPS.flatMap(({ presets }) => [...presets]).find(({ look }) => look.enter)!
    const after = withLook(withLook(emptyDoc().captions, moving.look), CAPTION_PRESETS[0].look)
    expect(asStored({ ...emptyDoc(), captions: after }).captions).toEqual(asStored({ ...emptyDoc(), captions: { ...emptyDoc().captions, ...CAPTION_PRESETS[0].look } }).captions)
  })
})

describe('what a text can do', () => {
  const styled = (style: object) => ({ ...newText('Halo', 0), style: { ...newText('', 0).style, ...style } })
  const box = { color: '#ffffff', opacity: 1, radius: 0.01 }

  it('keeps every animation, loop, bubble, word effect and shape', () => {
    const doc = {
      ...emptyDoc(),
      texts: [
        ...LOOPS.map((loop) => ({ ...newText(loop, 0), loop })),
        ...BUBBLES.map((shape) => styled({ box: { ...box, shape } })),
        ...WORD_FX.map((fx) => styled({ word: { fx, color: '#ffe23c' }, gradient: '#ff0000', glow: '#00ff00' })),
        ...ANIMS.map((enter) => ({ ...newText(enter, 0), enter, enterMs: 700, exitMs: 400 })),
      ],
      overlays: LOOPS.map((loop) => ({ ...newOverlay({ kind: 'color', color: '#ff0000' }, 0), loop, enterMs: 300 })),
    } as VideoDoc
    expect(saved(doc)).toEqual(asStored(doc))
    const icons = { ...emptyDoc(), texts: ICON_IDS.slice(0, 80).map((icon) => ({ ...newText(icon, 0), icon })) }
    expect(saved(icons)).toEqual(asStored(icons))
  })

  it.each([
    ['a loop', { loop: 'moonwalk' }], ['an icon', { icon: '../../etc/passwd' }],
    ['a bubble', styled({ box: { ...box, shape: 'cube' } })], ['a word effect', styled({ word: { fx: 'melt', color: '#ffffff' } })],
    ['a glow colour', styled({ glow: 'url(#x)' })], ['a gradient colour', styled({ gradient: 'red' })],
  ])('refuses or drops %s it does not know', (_, part) => {
    const doc = { ...emptyDoc(), texts: [{ ...newText('Halo', 0), ...part }] }
    let read: string
    try { read = JSON.stringify(parseVideoDoc(doc)) } catch { return }
    for (const bad of ['moonwalk', 'passwd', 'cube', 'melt', 'url(', '"red"']) expect(read).not.toContain(bad)
  })
})
