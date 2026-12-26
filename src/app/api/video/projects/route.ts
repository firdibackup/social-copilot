import { answer, readBody, text } from '@/lib/video/api'
import { emptyDoc } from '@/lib/video/defaults'
import { VIDEO_SIZES, type VideoRatio } from '@/lib/video/doc'
import { createVideoProject, listVideoProjects } from '@/lib/video/projects'

export const GET = (request: Request) => answer(request, async (scope) => ({ projects: await listVideoProjects(scope) }))

export const POST = (request: Request) => answer(request, async (scope) => {
  const { title, ratio } = await readBody(request)
  const shape = typeof ratio === 'string' && Object.hasOwn(VIDEO_SIZES, ratio) ? ratio as VideoRatio : '9:16'
  return { id: await createVideoProject(scope, { title: text(title, 120), doc: emptyDoc(shape) }) }
})
