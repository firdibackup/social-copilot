import { answer, readBody, text } from '@/lib/video/api'
import { listComponents, saveComponent } from '@/lib/video/component-store'

export const GET = (request: Request) => answer(request, listComponents)

export const POST = (request: Request) => answer(request, async (scope) => {
  const { name, media } = await readBody(request)
  return { id: await saveComponent(scope, text(name, 60), media) }
})
