import { answer, readBody } from '@/lib/video/api'
import { requestCutout } from '@/lib/video/requests'

export const POST = (request: Request) => answer(request, async (scope) => requestCutout(scope, await readBody(request)))
