/**
 * Filters and colour. `ctx.filter` does the work where the browser has it (Chrome, Firefox, and the server's Skia);
 * Safari has none, so it gets an approximation with blend modes. A tint is a blend over the picture's rectangle.
 */
import type { Look } from '../doc'
import { clamp } from './anim'
import { gradeOf } from './grade'

interface Tint { color: string; mode: GlobalCompositeOperation; alpha: number }

const PRESETS: Record<Look['filter'], { filter: string; tint: Tint | null }> = {
  none: { filter: '', tint: null },
  bw: { filter: 'grayscale(1) contrast(1.08)', tint: null },
  warm: { filter: 'saturate(1.12) brightness(1.03)', tint: { color: '#ff9a3c', mode: 'multiply', alpha: 0.2 } },
  cool: { filter: 'saturate(0.96) brightness(1.04)', tint: { color: '#4f9dff', mode: 'multiply', alpha: 0.2 } },
  vivid: { filter: 'saturate(1.38) contrast(1.1)', tint: null },
  vintage: { filter: 'sepia(0.42) contrast(0.92) brightness(1.04) saturate(0.86)', tint: null },
  cinema: { filter: 'contrast(1.16) saturate(0.84) brightness(0.95)', tint: { color: '#1f7a8c', mode: 'soft-light', alpha: 0.35 } },
}

const amount = (value: number) => clamp(value, -100, 100) / 100

export function lookFilter(look: Look): string {
  const parts = [PRESETS[look.filter].filter]
  if (look.brightness) parts.push(`brightness(${(1 + amount(look.brightness) * 0.6).toFixed(3)})`)
  if (look.contrast) parts.push(`contrast(${(1 + amount(look.contrast) * 0.6).toFixed(3)})`)
  if (look.saturation) parts.push(`saturate(${(1 + amount(look.saturation)).toFixed(3)})`)
  return parts.filter(Boolean).join(' ')
}

export const lookTint = (look: Look) => PRESETS[look.filter].tint
export const hasLook = (look: Look) => lookFilter(look) !== '' || lookTint(look) !== null || gradeOf(look) !== null

export const supportsFilter = (ctx: CanvasRenderingContext2D) => typeof (ctx as { filter?: unknown }).filter === 'string'

interface Rect { x: number; y: number; width: number; height: number }

/** After the picture was drawn: the tint, and without `ctx.filter` also a stand-in for the filter. */
export function paintLook(ctx: CanvasRenderingContext2D, look: Look, rect: Rect): void {
  const fill = (mode: GlobalCompositeOperation, color: string, alpha: number) => {
    if (alpha <= 0) return
    ctx.save()
    ctx.globalCompositeOperation = mode
    ctx.globalAlpha *= Math.min(1, alpha)
    ctx.fillStyle = color
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height)
    ctx.restore()
  }
  if (!supportsFilter(ctx)) {
    if (look.filter === 'bw') fill('saturation', '#808080', 1)
    if (look.filter === 'vintage') fill('color', '#a0784a', 0.3)
    if (look.filter === 'vivid') fill('saturation', '#ff0000', 0.25)
    if (look.saturation < 0) fill('saturation', '#808080', -amount(look.saturation))
    if (look.saturation > 0) fill('saturation', '#ff0000', amount(look.saturation) * 0.6)
    if (look.brightness > 0) fill('screen', '#ffffff', amount(look.brightness) * 0.5)
    if (look.brightness < 0) fill('multiply', '#000000', -amount(look.brightness) * 0.6)
    if (look.contrast > 0) fill('soft-light', '#808080', amount(look.contrast))
    if (look.contrast < 0) fill('source-over', '#808080', -amount(look.contrast) * 0.4)
  }
  const tint = lookTint(look)
  if (tint) fill(tint.mode, tint.color, tint.alpha)
}
