import { answer, readBody } from '@/lib/video/api'
import { requestSubtitle } from '@/lib/video/requests'

export const POST = (request: Request) => answer(request, async (scope) => ({ jobId: await requestSubtitle(scope, await readBody(request)) }))
