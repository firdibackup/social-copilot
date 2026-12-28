import { answer, uuid } from '@/lib/video/api'
import { VideoError } from '@/lib/video/error'
import { cancelVideoJob, getVideoJob } from '@/lib/video/jobs'
import { requestRetry } from '@/lib/video/requests'

type Context = RouteContext<'/api/video/jobs/[id]'>

export const GET = (request: Request, { params }: Context) => answer(request, async ({ userId }) => {
  const job = await getVideoJob(userId, uuid((await params).id, 'project_missing'))
  if (!job) throw new VideoError('project_missing')
  return { job }
})

/** Coba lagi. */
export const POST = (request: Request, { params }: Context) => answer(request, async ({ userId }) => {
  await requestRetry(userId, uuid((await params).id, 'project_missing'))
  return { ok: true }
})

/** Batal. */
export const DELETE = (request: Request, { params }: Context) => answer(request, async ({ userId }) =>
  ({ cancelled: await cancelVideoJob(userId, uuid((await params).id, 'project_missing')) }))
