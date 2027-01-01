import sharp from 'sharp'

/** What a picture lacks, measured from its pixels: the AI that looks at it misses an empty or a dark one at times. */
export type Flaw = 'gelap' | 'polos' | 'buram'

/** Mean brightness (0 to 255) below which a phone shows little more than a black screen behind the words. */
const DARK = 60
/** A fire at night or a mourning crowd is dark by nature; only black is too dark there. */
const DARK_CALM = 25
/** Star skies that read well on a phone measure 60 to 75, just as good ones a little under that. */
const DARK_NIGHT = 40
/** What the reel opens and closes with has to stop a thumb: good openings of earlier reels measure 105 to 175. */
const DARK_END = 90
/** What is dark by its subject: a title or a description that names the night sky or lights in it. */
const NIGHT = /\b(night(?! (cream|serum|table|stand))|midnight|starry|starlit|stargazing|meteors?|milky way|moon|moonlit|aurora|nebula|fireworks?|malam|bima sakti|bulan purnama|kembang api)\b/i
export const isNight = (words: string) => NIGHT.test(words)
/** The same for a photo or film somebody took: a concert hall is dark but for its stage. */
export const isDim = (words: string) => isNight(words) || /\b(concerts?|konser|on stage|panggung|lightsticks?)\b/i.test(words)
/** Of the 24 × 40 fields of a picture, the share that must show anything at all. */
const FILLED_MIN = 0.28
/** A soft picture has to show more: a blank card on a table is all smooth faces (measured on 350 pictures of earlier reels). */
const SOFT = { edge: 20, filled: 0.42 }
const FIELD_DEV = 3
/** The sharpest fiftieth of the edges, in brightness steps. Out of focus nothing gets near this. */
const EDGE_MIN = 12
const SIZE = { width: 384, height: 640, field: 16 }

/** `filled`: the share of the picture that isn't one flat colour. `edge`: how many brightness steps its sharpest lines jump. */
export async function measurePicture(bytes: Buffer): Promise<{ light: number; filled: number; edge: number }> {
  const { width, height, field } = SIZE
  const grey = await sharp(bytes).rotate().resize(width, height, { fit: 'cover' }).greyscale().raw().toBuffer()
  let sum = 0
  for (const value of grey) sum += value
  let filled = 0
  for (let top = 0; top < height; top += field) {
    for (let left = 0; left < width; left += field) {
      let total = 0
      let squares = 0
      for (let y = top; y < top + field; y++) {
        for (let x = left; x < left + field; x++) {
          const value = grey[y * width + x]
          total += value
          squares += value * value
        }
      }
      const count = field * field
      if (Math.sqrt(Math.max(0, squares / count - (total / count) ** 2)) > FIELD_DEV) filled++
    }
  }
  const steps = new Uint32Array(256)
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const at = y * width + x
      steps[Math.max(Math.abs(grey[at] - grey[at + 1]), Math.abs(grey[at] - grey[at + width]))]++
    }
  }
  let left = Math.floor((width - 1) * (height - 1) * 0.02)
  let edge = 255
  while (edge > 0 && (left -= steps[edge]) > 0) edge--
  return { light: sum / grey.length, filled: filled / (width / field * height / field), edge }
}

/** `end`: for the opening or the closing scene. */
export const isDark = (light: number, { calm = false, night = false, end = false } = {}): boolean =>
  light < (calm ? DARK_CALM : night ? DARK_NIGHT : end ? DARK_END : DARK)

export async function pictureFlaw(bytes: Buffer, when: { calm?: boolean; night?: boolean; end?: boolean } = {}): Promise<Flaw | null> {
  const { light, filled, edge } = await measurePicture(bytes)
  if (isDark(light, when)) return 'gelap'
  if (filled < FILLED_MIN || (edge < SOFT.edge && filled < SOFT.filled)) return 'polos'
  return edge < EDGE_MIN ? 'buram' : null
}
