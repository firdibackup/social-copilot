import { answer, readBody, text, uuid } from '@/lib/video/api'
import { copyVideoProject } from '@/lib/video/projects'

export const POST = (request: Request, { params }: RouteContext<'/api/video/projects/[id]/copy'>) => answer(request, async (scope) =>
  ({ id: await copyVideoProject(scope, uuid((await params).id, 'project_missing'), text((await readBody(request)).title, 120)) }))
