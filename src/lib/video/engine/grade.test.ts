import { createCanvas } from '@napi-rs/canvas'
import { describe, expect, it } from 'vitest'
import { parseVideoDoc } from '../validate'
import { drawFrame } from './draw'
import { applyRecipe, gradePixels, recipeOf } from './grade'
import { GRADE_GROUPS, RECIPES, type Rgb } from './grade-recipes'
import { clip, doc } from './test-doc'

const near = (seen: ArrayLike<number>, wanted: Rgb, by: number) => wanted.every((value, i) => Math.abs(seen[i] - value * 255) <= by)

describe('the ready colour looks', () => {
  it('has 118 of them, each once and in a known group', () => {
    expect(new Set(RECIPES.map((one) => one.id)).size).toBe(118)
    expect(new Set(RECIPES.map((one) => one.group))).toEqual(new Set(GRADE_GROUPS))
  })

  it('reads from the table what the recipe works out, for every look', () => {
    const colours: Rgb[] = [[0, 0, 0], [1, 1, 1], [0.2, 0.55, 0.3], [0.9, 0.4, 0.1], [0.35, 0.3, 0.8], [0.5, 0.5, 0.5]]
    for (const recipe of RECIPES) {
      const pixels = Uint8ClampedArray.from(colours.flatMap((colour) => [...colour.map((value) => value * 255), 255]))
      const start = [...pixels]
      gradePixels(pixels, { id: recipe.id, amount: 100 })
      for (let i = 0; i < colours.length; i++) {
        const from: Rgb = [start[i * 4] / 255, start[i * 4 + 1] / 255, start[i * 4 + 2] / 255]
        expect(near(pixels.slice(i * 4), applyRecipe(recipe, from), 4), `${recipe.id} ${from}`).toBe(true)
      }
    }
  }, 30_000) // A table of 36,000 colours for each of the 118.

  it('goes half way at half strength and leaves see-through pixels alone', () => {
    const pixels = Uint8ClampedArray.from([200, 80, 40, 255, 9, 9, 9, 0])
    const from: Rgb = [200 / 255, 80 / 255, 40 / 255]
    const to = applyRecipe(recipeOf('mono')!, from)
    gradePixels(pixels, { id: 'mono', amount: 50 })
    expect(near(pixels, [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2], 4)).toBe(true)
    expect([...pixels.slice(4)]).toEqual([9, 9, 9, 0])
  })
})

describe('a look on a clip', () => {
  const [W, H] = [108, 192]
  /** Red above, blue below. */
  const picture = () => {
    const canvas = createCanvas(W, H)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#c03020'; ctx.fillRect(0, 0, W, H / 2)
    ctx.fillStyle = '#2040c0'; ctx.fillRect(0, H / 2, W, H / 2)
    return { source: canvas as unknown as CanvasImageSource, width: W, height: H }
  }
  const draw = (change: Parameters<typeof clip>[1]) => {
    const ctx = createCanvas(W, H).getContext('2d') as unknown as CanvasRenderingContext2D
    const shown = picture()
    drawFrame(ctx, doc({ clips: [clip('a', { media: { kind: 'image', assetId: 'p' }, ...change })] }), 0, { picture: () => shown })
    return { top: [...ctx.getImageData(W / 2, 20, 1, 1).data], bottom: [...ctx.getImageData(W / 2, H - 20, 1, 1).data] }
  }
  const plain = { filter: 'none', brightness: 0, contrast: 0, saturation: 0 } as const

  it('is seen in the frame, and only when it has a strength', () => {
    expect(near(draw({ look: { ...plain, grade: { id: 'duo_api', amount: 100 } } }).top, applyRecipe(recipeOf('duo_api')!, [0xc0 / 255, 0x30 / 255, 0x20 / 255]), 5)).toBe(true)
    expect(draw({ look: { ...plain, grade: { id: 'duo_api', amount: 0 } } })).toEqual(draw({ look: plain }))
  })

  it('turns a clip upside down', () => {
    const [before, after] = [draw({}), draw({ flipY: true })]
    expect(after).toEqual({ top: before.bottom, bottom: before.top })
  })

  it('survives saving, and an unknown one is refused', () => {
    const made = doc({ clips: [clip('a', { flipY: true, look: { ...plain, grade: { id: 'senja', amount: 70 } } })], markers: [900, 200, 900] })
    const read = parseVideoDoc(JSON.parse(JSON.stringify(made)))
    expect(read.clips).toEqual(made.clips)
    expect(read.markers).toEqual([200, 900])
    expect(() => parseVideoDoc({ ...made, clips: [{ ...made.clips[0], look: { ...plain, grade: { id: 'x', amount: 1 } } }] })).toThrow()
  })
})
