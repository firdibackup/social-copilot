import { answer, readBody } from '@/lib/video/api'
import { requestVoice } from '@/lib/video/requests'

export const POST = (request: Request) => answer(request, async (scope) => ({ jobId: await requestVoice(scope, await readBody(request)) }))
