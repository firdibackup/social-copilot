import { createCanvas } from '@napi-rs/canvas'
import { beforeAll, describe, expect, it } from 'vitest'
import { newCredit } from '../defaults'
import type { TextItem, TextStyle, VideoDoc } from '../doc'
import { drawFrame } from './draw'
import { loadDocFonts } from './node/fonts'
import { boxForm, boxShown, isAutoShade, reformBox, setAutoShade, softBox, switchBox } from './soft'
import { clip, doc, text, textStyle, transform } from './test-doc'
import { setText } from './text'

const W = 540
const H = 960
const fonts = { fontFamily: (name: string) => name }
const nothing = { picture: () => null, fontFamily: (name: string) => name }
const context = () => createCanvas(W, H).getContext('2d') as unknown as CanvasRenderingContext2D

const LONG = 'Ilustrasi, bukan foto kejadian. Foto: Perkebunan Nusantara Jawa Barat / CC BY-SA 4.0'
const title = (box: TextStyle['box']) => text('title', { text: 'Pabrik teh tua', transform: { ...transform, y: 0.3 }, style: { ...textStyle, box } })
const credit = (box: TextStyle['box']): TextItem => {
  const made = newCredit(LONG, 0, 2000)
  return { ...made, id: 'credit', text: LONG, width: 0.9, style: { ...made.style, box } }
}
/** The lightest grey large bold white letters keep 3:1 on. */
const READS = 148
const onWhite = (over: Partial<VideoDoc>) => doc({ clips: [clip('sky', { media: { kind: 'color', color: '#FFFFFF' } })], ...over })
/** The red channel down the left edge, where there is never a letter or a box. */
function edge(project: VideoDoc) {
  const ctx = context()
  drawFrame(ctx, project, 1000, nothing)
  const { data } = ctx.getImageData(2, 0, 1, H)
  return Array.from({ length: H }, (_, y) => data[y * 4])
}

beforeAll(async () => { await loadDocFonts(onWhite({ texts: [title(softBox()), credit(softBox())] })) }, 60_000)

describe('a soft box', () => {
  it('is a shade across the frame that fades out, not a box', () => {
    const column = edge(onWhite({ texts: [title(softBox())] }))
    expect(column[Math.round(0.3 * H)]).toBeLessThanOrEqual(READS)
    expect(column[Math.round(0.8 * H)]).toBe(255)
    const jumps = column.slice(1).map((value, y) => Math.abs(value - column[y]))
    expect(Math.max(...jumps)).toBeLessThan(6)
  })

  it('leaves the picture alone without the box, or with a box of an old project', () => {
    for (const box of [null, { color: '#171827', opacity: 0.6, radius: 0.01 }]) {
      expect(edge(onWhite({ texts: [title(box)] })).every((value) => value === 255)).toBe(true)
    }
  })

  it('lies behind the subtitles, and goes when they are switched off', () => {
    const words = [{ text: 'halo', startMs: 800, endMs: 1400 }]
    const captions = (on: boolean) => ({ ...doc().captions, on, words, style: { ...textStyle, box: softBox(0.7) } })
    expect(edge(onWhite({ captions: captions(true) }))[Math.round(0.78 * H)]).toBeLessThanOrEqual(READS)
    expect(edge(onWhite({ captions: captions(false) }))[Math.round(0.78 * H)]).toBe(255)
  })

  it('keeps a long credit on one line with its licence, and only then', () => {
    const soft = setText(context(), credit(softBox()), fonts, W, H)
    expect(soft.block.lines).toHaveLength(1)
    expect(soft.text).toContain('…')
    expect(soft.text).toMatch(/CC BY-SA 4\.0$/)
    const old = setText(context(), credit({ color: '#171827', opacity: 0.6, radius: 0.01 }), fonts, W, H)
    expect(old.text).toBe(LONG)
    expect(old.block.lines.length).toBeGreaterThan(1)
  })

  it('keeps the English credits on one line too', () => {
    const text = 'Illustration, not a photo of the event. Photo: Perkebunan Nusantara Jawa Barat / CC BY-SA 4.0'
    const set = setText(context(), { ...credit(softBox()), text }, fonts, W, H)
    expect(set.block.lines).toHaveLength(1)
    expect(set.text).toMatch(/^Illustration, .*CC BY-SA 4\.0$/)
  })

  const words = [{ text: 'halo', startMs: 800, endMs: 1400 }]
  const spoken = () => ({ ...doc().captions, on: true, words, y: 0.6, style: { ...textStyle, box: softBox(0.7) } })
  /** The stretch of the left edge between the title at 0.3 and the subtitles at 0.6. */
  const between = (column: number[]) => column.slice(Math.round(0.3 * H), Math.round(0.6 * H))

  it('leaves no light band on a bright picture between the title and the subtitles', () => {
    const column = edge(onWhite({ texts: [title(softBox())], captions: spoken() }))
    // Never much lighter than under the letters themselves.
    expect(Math.max(...between(column))).toBeLessThan(column[Math.round(0.3 * H)] + 17)
    expect(column[Math.round(0.9 * H)]).toBe(255)
    const jumps = column.slice(1).map((value, y) => Math.abs(value - column[y]))
    expect(Math.max(...jumps)).toBeLessThan(6)
  })

  it('does not add to a dark picture between them', () => {
    const night = doc({ clips: [clip('night', { media: { kind: 'color', color: '#303030' } })], texts: [title(softBox())], captions: spoken() })
    // #303030 is 48. Halfway, the two fades alone leave 36 of it; the floor for bright pictures would leave about 20.
    expect(edge(night)[Math.round(0.47 * H)]).toBeGreaterThanOrEqual(35)
  })

  it('comes back as the shade when the box is switched off and on', () => {
    const off = switchBox(softBox(), false)
    expect(boxShown(off)).toBe(false)
    expect(edge(onWhite({ texts: [title(off)] })).every((value) => value === 255)).toBe(true)
    expect(switchBox(off, true)).toEqual(softBox(0.7))
  })

  it('is told apart from a plain box, which the switch brings the first time', () => {
    const plain = switchBox(null, true)!
    expect([softBox(), plain, { ...softBox(), shape: 'note' as const }].map(boxForm)).toEqual(['soft', 'plain', 'note'])
    for (const box of [plain, reformBox({ ...softBox(), color: '#c8242f' }, 'plain')]) {
      // Nothing of a shade beside it.
      expect(edge(onWhite({ texts: [title(box)] })).every((value) => value === 255)).toBe(true)
    }
    expect(reformBox({ ...softBox(), color: '#c8242f' }, 'plain').color).toBe('#c8242f')
    expect(isAutoShade(reformBox(plain, 'soft'))).toBe(true)
    // The corners of a bubble made from a shade are not those of a shade.
    expect(boxForm(reformBox(reformBox(softBox(), 'round'), 'plain'))).toBe('plain')
  })

  it('follows the picture only when it is automatic, also at a strength the app itself uses', () => {
    // Projects from before the mark: the two strengths of the app are automatic, any other one was chosen.
    expect([0.68, 0.7, 0.5].map((opacity) => isAutoShade(softBox(opacity)))).toEqual([true, true, false])
    const chosen = setAutoShade(softBox(0.7), false)
    expect(chosen).toEqual({ ...softBox(0.7), auto: false })
    expect(isAutoShade(chosen)).toBe(false)
    expect(isAutoShade(setAutoShade({ ...softBox(0.3), auto: false }, true))).toBe(true)
    // Off is off, and on again starts automatic.
    expect(isAutoShade(switchBox({ ...softBox(), auto: true }, false))).toBe(false)
    expect(isAutoShade(switchBox(switchBox(chosen, false), true))).toBe(true)
  })

  it('keeps a hard box the owner chose hard', () => {
    const card = { color: '#c8242f', opacity: 1, radius: 0.012 }
    expect(switchBox(card, true)).toBe(card)
    expect(switchBox(switchBox(card, false), true)).toEqual({ ...card, opacity: 0.8 })
  })
})
