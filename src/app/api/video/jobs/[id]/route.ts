import { answer, uuid } from '@/lib/video/api'
import { VideoError } from '@/lib/video/error'
import { getVideoJob } from '@/lib/video/jobs'
import { requestCancel, requestRetry } from '@/lib/video/requests'

type Context = RouteContext<'/api/video/jobs/[id]'>

export const GET = (request: Request, { params }: Context) => answer(request, async ({ userId }) => {
  const job = await getVideoJob(userId, uuid((await params).id, 'project_missing'))
  if (!job) throw new VideoError('project_missing')
  return { job }
})

/** Coba lagi. */
export const POST = (request: Request, { params }: Context) => answer(request, async (scope) => {
  await requestRetry(scope, uuid((await params).id, 'project_missing'))
  return { ok: true }
})

/** Batal, also of a planned post whose video or post failed. */
export const DELETE = (request: Request, { params }: Context) => answer(request, async ({ userId }) =>
  ({ cancelled: await requestCancel(userId, uuid((await params).id, 'project_missing')) }))
