import { answer, readBody, text } from '@/lib/video/api'
import { listMusic, takeMusic } from '@/lib/video/music'

export const GET = (request: Request) => answer(request, async () => ({ tracks: await listMusic() }))

/** Puts a track of the library among the account's files, so a project can use it. */
export const POST = (request: Request) => answer(request, async (scope) => ({ media: await takeMusic(scope, text((await readBody(request)).id, 20)) }))
