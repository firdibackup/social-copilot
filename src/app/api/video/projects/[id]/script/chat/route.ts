import { answer, readBody, uuid } from '@/lib/video/api'
import { askScriptChat } from '@/lib/video/script-chat'

type Context = RouteContext<'/api/video/projects/[id]/script/chat'>

/** One message about the script: what Mimo answers, and the script as it is after it. */
export const POST = (request: Request, { params }: Context) => answer(request, async (scope) =>
  askScriptChat(scope, uuid((await params).id, 'project_missing'), await readBody(request)))
