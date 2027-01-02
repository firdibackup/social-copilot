import 'server-only'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { toReferenceDataUrl } from './slide-image'
import { describeError } from './errors'
import type { SlidePhoto } from './assets'
import { editAllowed, editCommand, editGroup, type PhotoEditGroup } from './photo-edit-options'
import { cutPhoto } from './video/cutout'

/**
 * "Ubah dengan AI", one switch per group: PHOTO_EDIT_SUDUT, PHOTO_EDIT_ELEMEN, PHOTO_EDIT_LATAR. Empty is off, `semua`
 * is everyone, else the ids of the accounts that try it. A group opens for everyone only after its results with real
 * pictures were all right.
 */
export function photoEditGroups(userId: string): PhotoEditGroup[] {
  const on = (value = '') => value.trim() === 'semua' || value.split(',').some((id) => id.trim() !== '' && id.trim() === userId)
  return [
    ...(on(process.env.PHOTO_EDIT_SUDUT) ? ['sudut' as const] : []),
    ...(on(process.env.PHOTO_EDIT_ELEMEN) ? ['elemen' as const] : []),
    ...(on(process.env.PHOTO_EDIT_LATAR) ? ['latar' as const] : []),
  ]
}

/**
 * The photo with the change the owner chose: redrawn by the model (`change`), or already on its new background. What
 * the account may not do, or what fails, leaves the original: never a slide without its photo.
 */
export async function editedPhoto(userId: string, photo: SlidePhoto, note: string, skipped: string[], signal?: AbortSignal): Promise<SlidePhoto> {
  if (!editAllowed(note, photoEditGroups(userId))) return photo
  if (editGroup(note) !== 'latar') return { ...photo, change: editCommand(note) }
  try {
    const { bytes, width, height } = await onBackdrop(photo.bytes, note, signal)
    return { ...photo, bytes, width, height, dataUrl: await toReferenceDataUrl(bytes) }
  } catch (error) {
    signal?.throwIfAborted()
    console.error('photo backdrop:', describeError(error))
    skipped.push('latar foto (foto asli dipakai)')
    return { ...photo, kept: true }
  }
}

/** Where the table begins in the drawn backdrops (1200 × 1500). */
const BACKDROP = { width: 1200, height: 1500, table: 900 }
const FILES: Record<string, string> = { 'latar:kayu': 'kayu.jpg', 'latar:kafe': 'kafe.jpg' }
const LONGEST = 1600

/** One at a time: finding the subject takes 360 MB. */
let turn: Promise<unknown> = Promise.resolve()

/** The subject of `photo`, pixel for pixel and in its own place, before another background. */
export function onBackdrop(photo: Uint8Array, code: string, signal: AbortSignal = AbortSignal.timeout(120_000)): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const next = turn.then(async () => {
    signal.throwIfAborted()
    const dir = await mkdtemp(join(tmpdir(), 'latar-foto-'))
    try {
      const [source, out] = [join(dir, 'foto'), join(dir, 'potong.png')]
      await writeFile(source, photo)
      await cutPhoto(source, out, dir, signal, { whole: true })
      return await layOnBackdrop(out, code)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  turn = next.catch(() => {})
  return next
}

/** `cut` (a see-through picture) on the backdrop, with a shadow where it stands. */
export async function layOnBackdrop(cut: string | Buffer, code: string): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const { data: subject, info: { width, height } } = await sharp(cut).resize(LONGEST, LONGEST, { fit: 'inside', withoutEnlargement: true }).png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true })
  const box = await subjectBox(subject, width, height)
  // Cut off by the photo's lower edge, it doesn't stand on anything we can see.
  const stands = box.bottom < height * 0.985
  const back = await backdrop(code, width, height, stands ? box.bottom - height * 0.1 : height * 0.74)
  const bytes = await sharp(back).composite([
    ...(stands ? [{ input: shadow(box, width, height) }] : []),
    { input: subject },
  ]).jpeg({ quality: 92, mozjpeg: true }).toBuffer()
  return { bytes: new Uint8Array(bytes), width, height }
}

interface Box { left: number; right: number; bottom: number }

async function subjectBox(picture: Buffer, width: number, height: number): Promise<Box> {
  const alpha = await sharp(picture).extractChannel('alpha').raw().toBuffer()
  const box = { left: width, right: 0, bottom: 0 }
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      if (alpha[y * width + x] < 128) continue
      box.left = Math.min(box.left, x)
      box.right = Math.max(box.right, x)
      box.bottom = y
    }
  }
  return box
}

const shadow = ({ left, right, bottom }: Box, width: number, height: number): Buffer => {
  const wide = (right - left) / 2
  const middle = (left + right) / 2
  const blur = Math.max(4, height * 0.012)
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><filter id="b" x="-50%" y="-200%" width="200%" height="500%"><feGaussianBlur stdDeviation="${blur}"/></filter>`
    + `<ellipse cx="${middle}" cy="${bottom}" rx="${wide * 1.05}" ry="${height * 0.022}" fill="#1a0f08" opacity=".28" filter="url(#b)"/>`
    + `<ellipse cx="${middle}" cy="${bottom - height * 0.004}" rx="${wide * 0.86}" ry="${height * 0.011}" fill="#1a0f08" opacity=".5" filter="url(#b)"/></svg>`)
}

/** The background at the photo's size, its table beginning at `table`. */
async function backdrop(code: string, width: number, height: number, table: number): Promise<Buffer> {
  const from = Math.round(Math.min(height * 0.9, Math.max(height * 0.35, table)))
  const file = FILES[code]
  if (!file) {
    return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="w" x2="0" y2="1"><stop stop-color="#f7f4ef"/><stop offset="1" stop-color="#ece6dd"/></linearGradient>`
      + `<linearGradient id="f" x2="0" y2="1"><stop stop-color="#e3dbcf"/><stop offset=".35" stop-color="#ece6dd"/><stop offset="1" stop-color="#f3eee7"/></linearGradient></defs>`
      + `<rect width="${width}" height="${from}" fill="url(#w)"/><rect y="${from}" width="${width}" height="${height - from}" fill="url(#f)"/></svg>`)).png().toBuffer()
  }
  const scale = Math.max(width / BACKDROP.width, from / BACKDROP.table, (height - from) / (BACKDROP.height - BACKDROP.table))
  const size = { width: Math.ceil(BACKDROP.width * scale) + 1, height: Math.ceil(BACKDROP.height * scale) + 1 }
  const top = Math.min(size.height - height, Math.max(0, Math.round(BACKDROP.table * scale - from)))
  return sharp(join(process.cwd(), 'assets/latar-foto', file)).resize({ ...size, fit: 'fill' })
    .extract({ left: Math.floor((size.width - width) / 2), top, width, height }).toBuffer()
}
