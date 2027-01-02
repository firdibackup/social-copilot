import { loadAttachment } from '@/lib/attachments'
import { requireUser } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { getIdea } from '@/lib/ideas'
import { isUuid } from '@/lib/params'

/** The picture the owner attached to an idea, for Buat after a reload. */
export async function GET(request: Request) {
  const userId = await requireUser()
  const id = new URL(request.url).searchParams.get('id')
  const headers = { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' }
  if (!isUuid(id)) return new Response(null, { status: 400, headers })
  try {
    const path = (await getIdea(userId, id))?.attachment?.path
    const image = path ? await loadAttachment(userId, path) : null
    if (!image) return new Response(null, { status: 404, headers })
    return new Response(new Uint8Array(Buffer.from(image.slice(image.indexOf(',') + 1), 'base64')), { headers: { ...headers, 'content-type': 'image/jpeg' } })
  } catch (error) {
    console.error('[buat] lampiran ide gagal dibuka:', describeError(error))
    return new Response(null, { status: 500, headers })
  }
}
