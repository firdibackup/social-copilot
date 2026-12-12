import { requireAdmin } from '@/lib/auth'
import { BlogError } from '@/lib/blog'
import { MAX_UPLOAD_BYTES, storeCover, storeImage } from '@/lib/blog-images'
import { describeError } from '@/lib/errors'

/**
 * The image dialog's Unggah tab: one file (≤10 MB JPEG/PNG/WebP/AVIF, checked from its bytes), stored as WebP at
 * every width; `cover=1` adds the cover's crops. A route rather than an action: server actions stop at 9 MB.
 */
export async function POST(request: Request): Promise<Response> {
  await requireAdmin()
  try {
    const form = await request.formData()
    const file = form.get('file')
    if (!(file instanceof File)) throw new BlogError('Pilih file gambar.')
    if (file.size > MAX_UPLOAD_BYTES) throw new BlogError('Gambar maksimal 10 MB.')
    const source = { kind: 'upload' as const, alt: String(form.get('alt') ?? '').slice(0, 300), nameHint: file.name.replace(/\.\w+$/, ''), caption: String(form.get('caption') ?? '').slice(0, 300) }
    const bytes = Buffer.from(await file.arrayBuffer())
    const image = form.get('cover') === '1' ? await storeCover(bytes, source) : await storeImage(bytes, source)
    return Response.json({ ok: true, value: image }, { headers: { 'cache-control': 'no-store' } })
  } catch (error) {
    if (error instanceof BlogError) return Response.json({ ok: false, error: error.message }, { status: 400 })
    console.error('[blog] unggah gambar gagal:', describeError(error))
    return Response.json({ ok: false, error: 'Unggah gagal. Coba lagi.' }, { status: 500 })
  }
}
