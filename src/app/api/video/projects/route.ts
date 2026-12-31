import { isUuid } from '@/lib/params'
import { answer, readBody, text } from '@/lib/video/api'
import { startWith } from '@/lib/video/compose'
import { emptyDoc } from '@/lib/video/defaults'
import { VIDEO_SIZES, type VideoRatio } from '@/lib/video/doc'
import { VideoError } from '@/lib/video/error'
import { videoMediaByIds } from '@/lib/video/media'
import { createVideoProject, listVideoProjects } from '@/lib/video/projects'

export const GET = (request: Request) => answer(request, async (scope) => ({ projects: await listVideoProjects(scope) }))

/** `media`: a file of the library the video starts with, in the shape that suits it. */
export const POST = (request: Request) => answer(request, async (scope) => {
  const { title, ratio, media } = await readBody(request)
  if (typeof media === 'string') {
    const [file] = isUuid(media) ? await videoMediaByIds(scope.userId, [media]) : []
    if (file?.status !== 'ready') throw new VideoError('asset_missing')
    return { id: await createVideoProject(scope, { title: text(title, 120) || file.title, doc: startWith(file) }) }
  }
  const shape = typeof ratio === 'string' && Object.hasOwn(VIDEO_SIZES, ratio) ? ratio as VideoRatio : '9:16'
  return { id: await createVideoProject(scope, { title: text(title, 120), doc: emptyDoc(shape) }) }
})
