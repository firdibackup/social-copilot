import { answer, readBody, uuid } from '@/lib/video/api'
import { readReelPost, requestReelPost } from '@/lib/video/requests'

type Context = RouteContext<'/api/video/projects/[id]/post'>

/** The post this video already has, for a dialog that is about to move, loosen or cancel its schedule. */
export const GET = (request: Request, { params }: Context) => answer(request, async (scope) =>
  readReelPost(scope, uuid((await params).id, 'project_missing')))

/** A draft post of the last render, or a scheduled one when the owner picked a time, on the platforms they chose. */
export const POST = (request: Request, { params }: Context) => answer(request, async (scope) =>
  requestReelPost(scope, uuid((await params).id, 'project_missing'), await readBody(request)))
