import { getLocale } from 'next-intl/server'
import { resolveLocale } from '@/i18n/locale-config'
import { answer, readBody, text } from '@/lib/video/api'
import { listMusic, takeMusic } from '@/lib/video/music'

/** The songs everyone may use, or with `?kind=sfx` the sound effects. */
export const GET = (request: Request) => answer(request, async () => ({ tracks: await listMusic(new URL(request.url).searchParams.get('kind') === 'sfx' ? 'sfx' : 'music', resolveLocale(await getLocale())) }))

/** Puts one of them among the account's files, so a project can use it. */
export const POST = (request: Request) => answer(request, async (scope) => ({ media: await takeMusic(scope, text((await readBody(request)).id, 20), resolveLocale(await getLocale())) }))
