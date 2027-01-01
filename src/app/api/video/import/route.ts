import { getLocale } from 'next-intl/server'
import { answer, readBody } from '@/lib/video/api'
import { requestImport } from '@/lib/video/requests'

/** A search result, or a link the owner says they may use, becomes a file of the library. */
export const POST = (request: Request) => answer(request, async (scope) => requestImport(scope, await readBody(request), await getLocale()))
