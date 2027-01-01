import { isLineKind, shapeFillRule, strokeStyle, traceShape, type ShapeKind } from '../../shape-paths'
import type { Shape } from '../doc'

/** Right angles keep their points; a sharper corner drawn to a point would stick out of its layer. */
const POINTED: readonly ShapeKind[] = ['rect', 'frame', 'cross']

/**
 * A shape around the middle of the canvas, its outline inside `width` × `height`. `unit` is what the thickness of its
 * line is a share of, `radius` rounds the corners of a rectangle.
 */
export function drawShape(ctx: CanvasRenderingContext2D, { kind, hollow, line }: Shape, fill: string | CanvasGradient, width: number, height: number, radius: number, unit: number) {
  const open = isLineKind(kind)
  const thick = (line?.width ?? 0) * unit
  const [inX, inY] = [Math.min(thick, width * 0.9) / 2, Math.min(thick, height * 0.9) / 2]
  ctx.save()
  ctx.beginPath()
  traceShape(ctx, kind, { x: inX - width / 2, y: inY - height / 2, w: width - inX * 2, h: height - inY * 2 }, Math.max(0, radius - thick / 2))
  if (!open && !hollow) {
    ctx.fillStyle = fill
    ctx.fill(shapeFillRule(kind))
  }
  if (thick > 0) {
    const { cap, segments } = strokeStyle(line?.dash, thick, kind)
    ctx.strokeStyle = open ? fill : line?.color ?? fill
    ctx.lineWidth = thick
    ctx.lineCap = cap
    ctx.lineJoin = POINTED.includes(kind) ? 'miter' : 'round'
    ctx.setLineDash(segments)
    ctx.stroke()
  }
  ctx.restore()
}
