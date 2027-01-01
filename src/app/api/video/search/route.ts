import { answer } from '@/lib/video/api'
import { searchMedia } from '@/lib/video/media-search'

export const GET = (request: Request) => answer(request, async () => {
  const query = new URL(request.url).searchParams
  const kind = query.get('jenis') === 'video' ? 'video' : 'image'
  return { hits: await searchMedia(query.get('q') ?? '', kind, 24, AbortSignal.any([request.signal, AbortSignal.timeout(20_000)])) }
})
