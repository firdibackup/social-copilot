import { describeError } from '@/lib/errors'
import { loadTikTokPhoto, openTikTokVideo, readTikTokLink } from '@/lib/tiktok-media'

/** TikTok's servers fetch a post's photos or video here; the link itself is the permission (see tiktok-media.ts). */
export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const link = readTikTokLink((await params).file)
  if (!link) return new Response(null, { status: 404 })
  try {
    if (link.kind === 'mp4') {
      return (await openTikTokVideo(link.path, request.headers.get('range'))) ?? new Response(null, { status: 404 })
    }
    const photo = await loadTikTokPhoto(link.path)
    return new Response(new Uint8Array(photo), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    console.error('[tiktok] berkas gagal disajikan:', describeError(error))
    return new Response(null, { status: 502 })
  }
}
