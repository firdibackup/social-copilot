/**
 * A colour look worked out in numbers instead of `ctx.filter`: a table of what each colour becomes, read for every
 * pixel. The same code runs in the preview and in the server render, so both give the same colours, also in Safari.
 */
import type { Grade, Look } from '../doc'
import { RECIPES, type Recipe, type Rgb } from './grade-recipes'

/** Colours per side of the table; those between are mixed from their neighbours. */
const N = 33
const recipes = new Map(RECIPES.map((recipe) => [recipe.id, recipe]))
export const recipeOf = (id: string) => recipes.get(id)
export const gradeOf = (look: Look): Grade | null => (look.grade && look.grade.amount > 0 ? look.grade : null)

const unit = (value: number) => Math.min(1, Math.max(0, value))
const luma = ([red, green, blue]: Rgb) => red * 0.2126 + green * 0.7152 + blue * 0.0722
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
const each = (colour: Rgb, change: (value: number, channel: number) => number): Rgb => [change(colour[0], 0), change(colour[1], 1), change(colour[2], 2)]

/** What a recipe makes of one colour, 0..1 per channel. */
export function applyRecipe(recipe: Recipe, colour: Rgb): Rgb {
  let c = each(colour, (value) => Math.max(0, value) ** recipe.gamma)
  if (recipe.leaf) c = mix(c, [c[1] * 1.15, c[0] * 0.75, c[1] * 0.72], unit((c[1] - Math.max(c[0], c[2])) * 3))
  c = [c[0] * (1 + recipe.warm), c[1], c[2] * (1 - recipe.warm)]
  c = each(c, (value) => (value - 0.5) * recipe.contrast + 0.5)
  const grey = luma(c)
  c = mix([grey, grey, grey], c, recipe.saturation)
  const l = unit(grey)
  if (recipe.duo) c = mix(recipe.duo[0], recipe.duo[1], l * l * (3 - 2 * l) * 0.5 + l * 0.5)
  return each(c, (value, i) => unit(recipe.fade + (value + recipe.shade[i] * (1 - l) ** 2 + recipe.light[i] * l) * (1 - recipe.fade * 1.4)))
}

const tables = new Map<string, Float32Array>()
/** Values 0..255, red changing fastest. The last forty are kept: a video uses a few, the panel shows a group at a time. */
function tableOf(recipe: Recipe, amount: number): Float32Array {
  const key = `${recipe.id}|${amount}`
  const found = tables.get(key)
  if (found) { tables.delete(key); tables.set(key, found); return found }
  const table = new Float32Array(N ** 3 * 3)
  let at = 0
  for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let r = 0; r < N; r++) {
    const from: Rgb = [r / (N - 1), g / (N - 1), b / (N - 1)]
    for (const value of mix(from, applyRecipe(recipe, from), amount / 100)) table[at++] = value * 255
  }
  tables.set(key, table)
  if (tables.size > 40) tables.delete(tables.keys().next().value!)
  return table
}

// Where each of the 256 values lies between two steps of the table.
const STEP = new Uint8Array(256)
const PART = new Float32Array(256)
for (let value = 0; value < 256; value++) {
  const place = (value / 255) * (N - 1)
  STEP[value] = Math.min(N - 2, Math.floor(place))
  PART[value] = place - STEP[value]
}

/** Changes the colours of these pixels (RGBA) in place. See-through ones keep how see-through they are. */
export function gradePixels(pixels: Uint8ClampedArray, grade: Grade): void {
  const recipe = recipeOf(grade.id)
  if (!recipe) return
  const table = tableOf(recipe, grade.amount)
  const [R, G, B] = [3, N * 3, N * N * 3]
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue
    const r = PART[pixels[i]], g = PART[pixels[i + 1]], b = PART[pixels[i + 2]]
    const low = STEP[pixels[i]] * R + STEP[pixels[i + 1]] * G + STEP[pixels[i + 2]] * B
    const high = low + R + G + B
    // The cube between eight steps, cut into six: only four corners count for a colour.
    let one: number, two: number, w0: number, w1: number, w2: number, w3: number
    if (r >= g) {
      if (g >= b) { one = low + R; two = one + G; w0 = 1 - r; w1 = r - g; w2 = g - b; w3 = b }
      else if (r >= b) { one = low + R; two = one + B; w0 = 1 - r; w1 = r - b; w2 = b - g; w3 = g }
      else { one = low + B; two = one + R; w0 = 1 - b; w1 = b - r; w2 = r - g; w3 = g }
    } else if (b >= g) { one = low + B; two = one + G; w0 = 1 - b; w1 = b - g; w2 = g - r; w3 = r }
    else if (b >= r) { one = low + G; two = one + B; w0 = 1 - g; w1 = g - b; w2 = b - r; w3 = r }
    else { one = low + G; two = one + R; w0 = 1 - g; w1 = g - r; w2 = r - b; w3 = b }
    pixels[i] = table[low] * w0 + table[one] * w1 + table[two] * w2 + table[high] * w3
    pixels[i + 1] = table[low + 1] * w0 + table[one + 1] * w1 + table[two + 1] * w2 + table[high + 1] * w3
    pixels[i + 2] = table[low + 2] * w0 + table[one + 2] * w1 + table[two + 2] * w2 + table[high + 2] * w3
  }
}

/** The same, for all of a canvas. */
export function gradeCanvas(ctx: CanvasRenderingContext2D, width: number, height: number, grade: Grade): void {
  const image = ctx.getImageData(0, 0, width, height)
  gradePixels(image.data, grade)
  ctx.putImageData(image, 0, 0)
}
