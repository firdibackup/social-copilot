/** A word drawn once and kept as a picture, so a moving one costs one drawImage. */
import type { Sources } from './sources'
import { applyFace, baselineIn, paintLine, type Face, type Paint } from './text'

export interface Sprite { face: Face; text: string; width: number; lineHeightPx: number; paint: Paint }

/** Draws the cached word with its left edge at `x` and its line's top at `top`, scaled about its middle. */
export function drawWord(ctx: CanvasRenderingContext2D, sources: Sources, word: Sprite, x: number, top: number, scale: number) {
  const res = word.paint.scale
  const pad = Math.ceil(word.face.size * 0.6 + word.paint.stroke)
  const scratch = sources.scratch(`word:${word.text}|${word.paint.color}`, (word.width + pad * 2) * res, (word.lineHeightPx + pad * 2) * res)
  const tag = JSON.stringify([word.face, word.paint, sources.epoch])
  if (scratch.tag !== tag) {
    const s = scratch.ctx
    s.save()
    s.clearRect(0, 0, scratch.width, scratch.height)
    s.scale(res, res)
    applyFace(s, word.face)
    paintLine(s, word.face, word.text, pad, baselineIn(pad, word.lineHeightPx, word.face.size), word.paint)
    s.restore()
    scratch.tag = tag
  }
  ctx.save()
  ctx.translate(x + word.width / 2, top + word.lineHeightPx / 2)
  ctx.scale(scale / res, scale / res)
  ctx.drawImage(scratch.canvas, -(pad + word.width / 2) * res, -(pad + word.lineHeightPx / 2) * res)
  ctx.restore()
}
