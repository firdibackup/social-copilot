/**
 * Where everything is on the canvas, for picking and dragging in the editor. Pure: the same numbers `drawFrame`
 * places things by, so the box around a text fits its letters. All values are pixels of the finished video.
 * Enter and exit animations are left out: the box marks where the item rests.
 */
import type { Captions, Overlay, TextItem, VideoDoc } from '../doc'
import { keyframed } from './anim'
import { captionLayout } from './captions'
import type { Sources } from './sources'
import { faceOf, layoutBlock } from './text'
import { activeClips, clipSpans, isVisible } from './time'

export interface Box {
  /** The item's id; subtitles are `CAPTIONS_ID`. */
  id: string
  kind: 'clip' | 'overlay' | 'text' | 'captions'
  /** Centre of the box. */
  cx: number
  cy: number
  /** With the item's scale applied. */
  width: number
  height: number
  rotation: number
  /** The point it turns and grows around: the item's own position. */
  x: number
  y: number
  scale: number
  /** Texts only: the widest line before scaling, what a side handle pulls on. */
  inner?: number
}

export const CAPTIONS_ID = 'captions'

type Fonts = Pick<Sources, 'fontFamily'>

/** A vector turned by `degrees`. */
export function turn(x: number, y: number, degrees: number): { x: number; y: number } {
  const a = (degrees * Math.PI) / 180
  return { x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) }
}

export function textBox(ctx: CanvasRenderingContext2D, item: TextItem, atMs: number, fonts: Fonts, W: number, H: number): Box {
  const state = keyframed(item.transform, item.keyframes, atMs - item.startMs)
  const { style } = item
  const size = style.size * W
  const block = layoutBlock(ctx, faceOf(style, size, fonts), style, item.text, item.width * W)
  const filled = block.lines.filter((line) => line.width > 0)
  const left = filled.length ? Math.min(...filled.map((line) => line.x)) : 0
  const right = filled.length ? Math.max(...filled.map((line) => line.x + line.width)) : block.width
  const stroke = style.stroke ? style.stroke.width * W : 0
  // A text on a box is selected by its box; a bare one with a little air around the letters.
  const padX = style.box ? size * 0.35 : size * (style.italic ? 0.2 : 0.08) + stroke
  const padY = style.box ? size * 0.18 : size * 0.06 + stroke
  const x = state.x * W
  const y = state.y * H
  const shift = turn(((left + right) / 2 - block.width / 2) * state.scale, 0, state.rotation)
  return {
    id: item.id, kind: 'text', cx: x + shift.x, cy: y + shift.y, x, y, scale: state.scale, rotation: state.rotation,
    width: (right - left + padX * 2) * state.scale, height: (block.height + padY * 2) * state.scale, inner: right - left,
  }
}

export function overlayBox(item: Overlay, atMs: number, W: number, H: number): Box {
  const state = keyframed(item.transform, item.keyframes, atMs - item.startMs)
  const x = state.x * W
  const y = state.y * H
  return {
    id: item.id, kind: 'overlay', cx: x, cy: y, x, y, scale: state.scale, rotation: state.rotation,
    width: item.width * W * state.scale, height: item.height * H * state.scale,
  }
}

export function captionBox(ctx: CanvasRenderingContext2D, captions: Captions, atMs: number, fonts: Fonts, W: number, H: number): Box | null {
  const layout = captionLayout(ctx, captions, atMs, fonts, W, H)
  if (!layout) return null
  const cy = layout.top + layout.height / 2
  return {
    id: CAPTIONS_ID, kind: 'captions', cx: W / 2, cy, x: W / 2, y: captions.y * H, scale: 1, rotation: 0,
    width: layout.widest + layout.size * 0.7, height: layout.height + layout.size * 0.36,
  }
}

/** What can be picked at `atMs`, bottom first, in the order it is drawn. */
export function itemBoxes(ctx: CanvasRenderingContext2D, doc: VideoDoc, atMs: number, fonts: Fonts, W: number, H: number): Box[] {
  const boxes: Box[] = []
  const active = activeClips(clipSpans(doc), atMs)
  if (active) boxes.push({ id: active.current.clip.id, kind: 'clip', cx: W / 2, cy: H / 2, x: W / 2, y: H / 2, width: W, height: H, rotation: 0, scale: 1 })
  for (const item of doc.overlays) if (isVisible(item, atMs)) boxes.push(overlayBox(item, atMs, W, H))
  for (const item of doc.texts) if (isVisible(item, atMs) && item.text.trim()) boxes.push(textBox(ctx, item, atMs, fonts, W, H))
  const captions = captionBox(ctx, doc.captions, atMs, fonts, W, H)
  if (captions) boxes.push(captions)
  return boxes
}

export function insideBox(box: Box, x: number, y: number): boolean {
  const local = turn(x - box.cx, y - box.cy, -box.rotation)
  return Math.abs(local.x) <= box.width / 2 && Math.abs(local.y) <= box.height / 2
}

/** The topmost box under the point. */
export const hitBox = (boxes: readonly Box[], x: number, y: number): Box | null =>
  boxes.findLast((box) => insideBox(box, x, y)) ?? null
