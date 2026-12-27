import { getLocale } from 'next-intl/server'
import { answer, readBody } from '@/lib/video/api'
import { imagePrice, requestImage } from '@/lib/video/requests'

/** What one picture costs and what is left. */
export const GET = (request: Request) => answer(request, (scope) => imagePrice(scope.userId))

export const POST = (request: Request) => answer(request, async (scope) => requestImage(scope, await readBody(request), await getLocale()))
