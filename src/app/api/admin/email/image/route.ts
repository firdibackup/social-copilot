import { requireAdmin } from '@/lib/auth'
import { BlogError } from '@/lib/blog'
import { MAX_UPLOAD_BYTES, storeEmailImage } from '@/lib/blog-images'
import { describeError } from '@/lib/errors'

/**
 * Admin › Email's image upload: one file (≤10 MB JPEG/PNG/WebP/AVIF, checked from its bytes), stored as a public JPEG
 * for the email's HTML. A route rather than an action: server actions stop at 9 MB.
 */
export async function POST(request: Request): Promise<Response> {
  await requireAdmin()
  try {
    const file = (await request.formData()).get('file')
    if (!(file instanceof File)) throw new BlogError('Pilih file gambar.')
    if (file.size > MAX_UPLOAD_BYTES) throw new BlogError('Gambar maksimal 10 MB.')
    const image = await storeEmailImage(Buffer.from(await file.arrayBuffer()), file.name.replace(/\.\w+$/, ''))
    return Response.json({ ok: true, value: image }, { headers: { 'cache-control': 'no-store' } })
  } catch (error) {
    if (error instanceof BlogError) return Response.json({ ok: false, error: error.message }, { status: 400 })
    console.error('[admin] unggah gambar email gagal:', describeError(error))
    return Response.json({ ok: false, error: 'Unggah gagal. Coba lagi.' }, { status: 500 })
  }
}
