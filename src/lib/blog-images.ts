import 'server-only'
import { randomBytes } from 'node:crypto'
import sharp from 'sharp'
import { BLOG_BUCKET, BlogError } from './blog'
import type { BlogCover, BlogImageData } from './blog-options'
import { AI_CAPTION, IMAGE_WIDTHS, slugify, type ImageCredit, type ImageKind } from './blog-render'
import { db, unwrap } from './supabase'

/** Uploads: at most 10 MB of JPEG, PNG, WebP or AVIF (SPEC.md §8), checked from the bytes, not the file name. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
const FORMATS = new Set(['jpeg', 'png', 'webp', 'heif'])
/** A side longer than this is a poster, not a blog image; refused before sharp decodes it. */
const MAX_INPUT_PIXELS = 50_000_000
const QUALITY = 80
/** The cover's link picture and the three crops BlogPosting's `image` asks for. */
const COVER_CROPS = { og: [1200, 630], wide: [1200, 675], standard: [1200, 900], square: [1200, 1200] } as const

/** IPTC DigitalSourceType for AI images (SPEC.md §8, for transparency). */
const AI_XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"><Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`

const bucket = () => db().storage.from(BLOG_BUCKET)

async function put(path: string, bytes: Buffer, contentType = 'image/webp'): Promise<string> {
  unwrap(await bucket().upload(path, bytes, { contentType, cacheControl: '31536000', upsert: false }))
  return bucket().getPublicUrl(path).data.publicUrl
}

export interface ImageSource {
  kind: ImageKind
  alt: string
  /** For a name when the alt is still empty, e.g. the post's title or the AI prompt. */
  nameHint: string
  caption?: string
  credit?: ImageCredit | null
}

/** Reads the bytes as an image, or explains why they aren't one we take. */
async function decode(bytes: Buffer): Promise<ReturnType<typeof sharp>> {
  if (bytes.length === 0) throw new BlogError('File kosong.')
  if (bytes.length > MAX_UPLOAD_BYTES) throw new BlogError('Gambar maksimal 10 MB.')
  const image = sharp(bytes, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
  const meta = await image.metadata().catch(() => null)
  if (!meta?.format || !FORMATS.has(meta.format) || (meta.format === 'heif' && meta.compression !== 'av1')) {
    throw new BlogError('Format gambar harus JPG, PNG, WebP, atau AVIF.')
  }
  return image
}

/** `2026/12/<alt-or-hint>-<random>`: a readable name (SPEC.md §8), unique without a lookup. */
function basePath(source: ImageSource): string {
  const now = new Date()
  const name = slugify(source.alt || source.nameHint, 50) || 'gambar'
  return `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${name}-${randomBytes(3).toString('hex')}`
}

/**
 * Stores an image at each width it reaches (640/960/1280/1600, never enlarged), as WebP without EXIF (GPS included),
 * oriented by its EXIF first. Returns the largest as `src`.
 */
export async function storeImage(bytes: Buffer, source: ImageSource): Promise<BlogImageData> {
  const image = await decode(bytes)
  const oriented = await image.rotate().toBuffer({ resolveWithObject: true })
  const { width: fullWidth, height: fullHeight } = oriented.info
  const reached = IMAGE_WIDTHS.filter((width) => width <= fullWidth)
  const widths = reached.length > 0 ? [...reached] : [fullWidth]
  const base = basePath(source)
  let largest = { url: '', width: 0, height: 0, bytes: 0 }
  for (const width of widths) {
    let pipeline = sharp(oriented.data).resize({ width, withoutEnlargement: true }).webp({ quality: QUALITY })
    if (source.kind === 'ai') pipeline = pipeline.withXmp(AI_XMP)
    const out = await pipeline.toBuffer({ resolveWithObject: true })
    const url = await put(`${base}-${width}.webp`, out.data)
    if (width >= largest.width) largest = { url, width: out.info.width, height: out.info.height, bytes: out.data.length }
  }
  return {
    src: largest.url,
    widths: widths.filter((width) => (IMAGE_WIDTHS as readonly number[]).includes(width)),
    alt: source.alt.trim(),
    width: largest.width || fullWidth,
    height: largest.height || fullHeight,
    bytes: largest.bytes,
    kind: source.kind,
    caption: source.kind === 'ai' ? (source.caption?.trim() || AI_CAPTION) : (source.caption?.trim() ?? ''),
    credit: source.kind === 'stock' ? (source.credit ?? null) : null,
  }
}

/**
 * An Admin › Email image, in the same public bucket under `email/` (mail apps load images by public URL). JPEG on
 * white, since Outlook shows no WebP; twice the email's 496 px for sharp phone screens.
 */
export async function storeEmailImage(bytes: Buffer, name: string): Promise<{ url: string; width: number; height: number }> {
  const image = await decode(bytes)
  const out = await image
    .rotate()
    .resize({ width: 992, withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer({ resolveWithObject: true })
  const url = await put(`email/${basePath({ kind: 'upload', alt: '', nameHint: name })}.jpg`, out.data, 'image/jpeg')
  return { url, width: out.info.width, height: out.info.height }
}

/** An article image plus the cover's fixed crops (link picture 1200×630; 16:9, 4:3 and 1:1 for structured data). */
export async function storeCover(bytes: Buffer, source: ImageSource): Promise<BlogCover> {
  const stored = await storeImage(bytes, source)
  const image = await decode(bytes)
  const oriented = await image.rotate().toBuffer()
  const base = stored.src.replace(/-\d+\.webp$/, '').split(`/object/public/${BLOG_BUCKET}/`)[1]
  // The link picture is JPEG: WhatsApp, Facebook and LinkedIn all read it. The schema crops stay WebP.
  const crop = async ([width, height]: readonly [number, number], name: string) => {
    const resized = sharp(oriented).resize(width, height, { fit: 'cover', position: sharp.strategy.attention })
    let pipeline = name === 'og' ? resized.jpeg({ quality: 85, mozjpeg: true }) : resized.webp({ quality: QUALITY })
    if (source.kind === 'ai') pipeline = pipeline.withXmp(AI_XMP)
    return name === 'og' ? put(`${base}-og.jpg`, await pipeline.toBuffer(), 'image/jpeg') : put(`${base}-${name}.webp`, await pipeline.toBuffer())
  }
  const [og, wide, standard, square] = await Promise.all([
    crop(COVER_CROPS.og, 'og'), crop(COVER_CROPS.wide, '16x9'), crop(COVER_CROPS.standard, '4x3'), crop(COVER_CROPS.square, '1x1'),
  ])
  return { ...stored, crops: { og, wide, standard, square } }
}
