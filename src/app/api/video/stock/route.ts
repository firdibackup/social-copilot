import { getLocale } from 'next-intl/server'
import { answer, readBody, text } from '@/lib/video/api'
import { listStock, takeStock } from '@/lib/video/stock'

/** The sound effects and backgrounds this user may take. */
export const GET = (request: Request) => answer(request, async ({ userId }) => ({ items: await listStock(userId, await getLocale()) }))

/** `{id}`: one of them as a file of this account, ready to put in a project. */
export const POST = (request: Request) => answer(request, async (scope) =>
  ({ media: await takeStock(scope, text((await readBody(request)).id, 20), await getLocale()) }))
