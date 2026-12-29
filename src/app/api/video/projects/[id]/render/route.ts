import { answer, readBody, uuid } from '@/lib/video/api'
import { exportTerms } from '@/lib/video/export-terms'
import { loadVideoProject } from '@/lib/video/projects'
import { requestRender } from '@/lib/video/requests'

/** What the export costs now, for the dialog; the worker asks again before it charges. */
export const GET = (request: Request, { params }: RouteContext<'/api/video/projects/[id]/render'>) => answer(request, async (scope) => {
  const { id } = await loadVideoProject(scope, uuid((await params).id, 'project_missing'))
  return exportTerms(scope.userId, id)
})

export const POST = (request: Request, { params }: RouteContext<'/api/video/projects/[id]/render'>) => answer(request, async (scope) =>
  ({ jobId: await requestRender(scope, uuid((await params).id, 'project_missing'), await readBody(request)) }))
