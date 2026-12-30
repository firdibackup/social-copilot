import type { VideoDoc } from '../../doc'
import { everyTracks } from '../../nested'
import { MORE_TRANSITIONS, type MoreTransition } from '../fx/catalogue'
import { hasEffects, shaderOf } from '../fx/shader'
import { drawMoreTransition } from '../fx/transitions'
import { shadeInBrowser } from '../fx/webgl'
import type { Scratch, Sources } from '../sources'

const SIDE = 16
const warmed = new Set<string>()
let waiting: Promise<unknown> = Promise.resolve()

/**
 * Builds the shaders of a document before its playhead gets there: building one holds the page for a tenth of a second,
 * which shows as a hitch in the middle of a transition. One at a time, with a pause for the page in between.
 */
export function warmShaders(doc: VideoDoc): void {
  const later = (name: string, build: () => void) => {
    if (warmed.has(name)) return
    warmed.add(name)
    waiting = waiting.then(() => new Promise((next) => setTimeout(next, 50))).then(build).catch(() => {})
  }
  const scratch = (): Scratch => {
    const canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE })
    return { canvas, ctx: canvas.getContext('2d')!, width: SIDE, height: SIDE, tag: '' }
  }
  const levels = everyTracks(doc)
  for (const { effects } of levels.flatMap(({ clips, overlays }) => [...clips, ...overlays])) {
    if (!hasEffects(effects)) continue
    const shader = shaderOf(effects, SIDE, SIDE, SIDE, 0)
    later(shader.key, () => { shadeInBrowser(scratch(), shader, scratch()) })
  }
  for (const { transition: { kind } } of levels.flatMap(({ clips }) => clips)) {
    if (!(MORE_TRANSITIONS as readonly string[]).includes(kind)) continue
    later(`transition:${kind}`, () => {
      const [from, to, out] = [scratch(), scratch(), scratch()]
      const sources = { shade: (_key, input, shader) => shadeInBrowser(input, shader, out) ? out.canvas : null } as Pick<Sources, 'shade'> as Sources
      for (const progress of [0.3, 0.7]) drawMoreTransition(out.ctx, kind as MoreTransition, progress, from, to, sources, 0, SIDE, SIDE)
    })
  }
}
