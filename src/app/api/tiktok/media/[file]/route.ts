import { describeError } from '@/lib/errors'
import { loadTikTokPhoto, readTikTokPhotoLink } from '@/lib/tiktok-media'

/** TikTok's servers fetch a post's photos here; the link itself is the permission (see tiktokPhotoUrls). */
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const path = readTikTokPhotoLink((await params).file)
  if (!path) return new Response(null, { status: 404 })
  try {
    const photo = await loadTikTokPhoto(path)
    return new Response(new Uint8Array(photo), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[tiktok] foto gagal disajikan:', describeError(error))
    return new Response(null, { status: 502 })
  }
}
