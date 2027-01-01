import { answer, uuid } from '@/lib/video/api'
import { deleteComponent } from '@/lib/video/component-store'

export const DELETE = (request: Request, { params }: RouteContext<'/api/video/components/[id]'>) => answer(request, async (scope) => {
  await deleteComponent(scope, uuid((await params).id, 'component_missing'))
  return { ok: true }
})
