/** Canvas 2D document renderer, usable in the editor and headless Chromium. No DOM or network access. */
import type { Color, DesignNode, Effect, DesignPage, Paint, ShapeNode, TextNode, TextStyle } from './design-doc'
import { isLineKind, shapeFillRule, strokeStyle, traceShape, tracePath } from './shape-paths'
import { gradientGeometry } from './gradients'
import { imageFilterCss } from './image-adjust'

export type DesignImages = ReadonlyMap<string, { image: CanvasImageSource; width: number; height: number }>
export const colorCss = ({ srgb: { r, g, b, a } }: Color) => `rgba(${r * 255},${g * 255},${b * 255},${a})`
type Segment = { text: string; style: TextStyle; width: number }
export type DesignTextLine = { segments: Segment[]; width: number; height: number; ascent: number; descent: number; align: 'left' | 'center' | 'right'; direction: 'ltr' | 'rtl' | 'inherit'
  /** The index of the paragraph the line belongs to. */
  paragraph: number
  /** The line ends inside a word that is wider than the box. */
  broken?: boolean }

function setFont(ctx: CanvasRenderingContext2D, style: TextStyle, familyOf: (name: string) => string) {
  ctx.font = `${style.fontStyle === 'Italic' ? 'italic ' : ''}${style.axes.wght} ${style.fontSize}px ${familyOf(style.fontFamily)}`
  ctx.letterSpacing = `${(style.letterSpacing ?? 0) * style.fontSize / 100}px`
}

/** Word wrapping retains run styles and uses actual glyph metrics, including letter spacing. */
export function layoutDesignText(ctx: CanvasRenderingContext2D, node: TextNode, familyOf: (name: string) => string, factor = 1): DesignTextLine[] {
  const lines: DesignTextLine[] = []
  const maxWidth = node.box.mode === 'autoWidth' ? Infinity : node.box.width
  for (const [index, paragraph] of node.content.entries()) {
    const fontSize = (size: number) => node.box.autoFit.enabled
      ? Math.max(node.box.autoFit.min, Math.min(node.box.autoFit.max, size * factor)) : size * factor
    const first = { ...paragraph.runs[0].style, fontSize: fontSize(paragraph.runs[0].style.fontSize) }
    const fresh = (): DesignTextLine => ({ segments: [], width: 0, height: first.fontSize * paragraph.style.lineHeight,
      ascent: 0, descent: 0, align: paragraph.style.align, direction: paragraph.style.direction === 'auto' ? 'inherit' : paragraph.style.direction,
      paragraph: index })
    let line = fresh()
    let pendingSpace: TextStyle | null = null
    const add = (text: string, style: TextStyle) => {
      setFont(ctx, style, familyOf)
      const probe = ctx.measureText('Hg')
      const previous = line.segments.at(-1)
      const sameStyle = previous?.style === style
      const width = ctx.measureText(sameStyle ? previous.text + text : text).width
      if (sameStyle) {
        line.width += width - previous.width
        previous.text += text
        previous.width = width
      } else {
        line.segments.push({ text, style, width })
        line.width += width
      }
      line.ascent = Math.max(line.ascent, probe.fontBoundingBoxAscent ?? style.fontSize * 0.9)
      line.descent = Math.max(line.descent, probe.fontBoundingBoxDescent ?? style.fontSize * 0.25)
      line.height = Math.max(line.height, style.fontSize * paragraph.style.lineHeight)
    }
    const finish = () => { lines.push(line); line = fresh(); pendingSpace = null }
    for (const run of paragraph.runs) {
      const style = { ...run.style, fontSize: fontSize(run.style.fontSize) }
      const text = style.case === 'upper' ? run.text.toUpperCase() : run.text
      for (const token of text.match(/\n|[^\S\n]+|[^\s]+/gu) ?? []) {
        if (token === '\n') { finish(); continue }
        if (/^\s+$/u.test(token)) { pendingSpace = style; continue }
        setFont(ctx, style, familyOf)
        const wordWidth = ctx.measureText(token).width
        let spaceWidth = 0
        if (pendingSpace && line.segments.length) {
          setFont(ctx, pendingSpace, familyOf)
          spaceWidth = ctx.measureText(' ').width
        }
        if (line.segments.length && line.width + spaceWidth + wordWidth > maxWidth) finish()
        if (pendingSpace && line.segments.length) add(' ', pendingSpace)
        pendingSpace = null
        if (wordWidth <= maxWidth) add(token, style)
        else for (const char of Array.from(token)) {
          setFont(ctx, style, familyOf)
          if (line.segments.length && line.width + ctx.measureText(char).width > maxWidth) { line.broken = true; finish() }
          add(char, style)
        }
      }
    }
    finish()
  }
  return lines
}

function paintStyle(ctx: CanvasRenderingContext2D, paint: Exclude<Paint, { type: 'image' }>, w: number, h: number) {
  if (paint.type === 'none') return 'rgba(0,0,0,0)'
  if (paint.type === 'solid') return colorCss(paint.color)
  // Design angles run from the +x axis; gradientGeometry takes CSS angles (0 = up), the same line 90° on.
  const geometry = gradientGeometry({ kind: paint.kind, angle: paint.angle + 90 }, { x: 0, y: 0, w, h })
  const gradient = geometry.kind === 'radial' ? ctx.createRadialGradient(geometry.cx, geometry.cy, 0, geometry.cx, geometry.cy, geometry.r)
    : ctx.createLinearGradient(geometry.x0, geometry.y0, geometry.x1, geometry.y1)
  for (const stop of paint.stops) gradient.addColorStop(stop.offset, colorCss(stop.color))
  return gradient
}

function drawImage(ctx: CanvasRenderingContext2D, paint: Extract<Paint, { type: 'image' }>, w: number, h: number, images: DesignImages) {
  const source = images.get(paint.assetId)
  if (!source) throw new Error(`image_unavailable:${paint.assetId}`)
  // The crop is in fractions of the source, so it holds whatever resolution the asset is served at.
  const fraction = paint.crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const crop = { x: fraction.x * source.width, y: fraction.y * source.height,
    width: fraction.width * source.width, height: fraction.height * source.height }
  const scale = paint.fit === 'contain' ? Math.min(w / crop.width, h / crop.height) : Math.max(w / crop.width, h / crop.height)
  const dw = paint.fit === 'stretch' ? w : crop.width * scale
  const dh = paint.fit === 'stretch' ? h : crop.height * scale
  let image = source.image
  if (paint.maskAssetId) {
    const mask = images.get(paint.maskAssetId)
    if (!mask) throw new Error(`image_unavailable:${paint.maskAssetId}`)
    const masked = new OffscreenCanvas(source.width, source.height)
    const context = masked.getContext('2d')
    if (!context) throw new Error('canvas_unavailable')
    context.drawImage(image, 0, 0, source.width, source.height)
    context.globalCompositeOperation = 'destination-in'
    context.drawImage(mask.image, 0, 0, source.width, source.height)
    image = masked
  }
  ctx.save()
  const adjust = paint.adjust ? imageFilterCss(paint.adjust) : 'none'
  if (adjust !== 'none') ctx.filter = withFilter(ctx.filter, adjust)
  if (paint.flipX || paint.flipY) {
    // Mirror about the box centre, so the flipped picture stays in its box.
    ctx.translate(paint.flipX ? w : 0, paint.flipY ? h : 0)
    ctx.scale(paint.flipX ? -1 : 1, paint.flipY ? -1 : 1)
  }
  ctx.drawImage(image, crop.x, crop.y, crop.width, crop.height, (w - dw) / 2, (h - dh) / 2, dw, dh)
  ctx.restore()
}

function fillPath(ctx: CanvasRenderingContext2D, paint: Paint, w: number, h: number, images: DesignImages, rule: CanvasFillRule = 'nonzero') {
  if (paint.type !== 'image') {
    ctx.fillStyle = paintStyle(ctx, paint, w, h)
    ctx.fill(rule)
    return
  }
  ctx.save()
  ctx.clip(rule)
  drawImage(ctx, paint, w, h, images)
  ctx.restore()
}

function shapePath(ctx: CanvasRenderingContext2D, node: ShapeNode) {
  const box = { x: 0, y: 0, w: node.size.width, h: node.size.height }
  ctx.beginPath()
  if (node.kind !== 'path') traceShape(ctx, node.kind, box, node.cornerRadius)
  else if (node.path) tracePath(ctx, node.path.points, node.path.closed, box)
}

/** Whether a shape node is filled: lines never are, nor open-or-closed paths with no fill paint. */
const shapeFilled = (node: ShapeNode) => node.fill.type !== 'none' && (node.kind === 'path' || !isLineKind(node.kind))

/** The text's lines after auto-fit, and where the first one starts in the box (vertical alignment). */
export function fitText(ctx: CanvasRenderingContext2D, node: TextNode, familyOf: (name: string) => string) {
  let lines = layoutDesignText(ctx, node, familyOf)
  let height = lines.reduce((sum, line) => sum + line.height, 0)
  if (node.box.autoFit.enabled) {
    const largest = Math.max(...node.content.flatMap(p => p.runs.map(r => r.style.fontSize)))
    for (let size = Math.min(largest, node.box.autoFit.max); size >= node.box.autoFit.min; size--) {
      lines = layoutDesignText(ctx, node, familyOf, size / largest)
      height = lines.reduce((sum, line) => sum + line.height, 0)
      // A word cut in two fits the box but reads broken: go smaller while the box's minimum allows it.
      if (height <= node.box.height && lines.every(line => line.width <= node.box.width && !line.broken)) break
    }
  }
  const top = node.box.verticalAlign === 'middle' ? (node.box.height - height) / 2 : node.box.verticalAlign === 'bottom' ? node.box.height - height : 0
  return { lines, top }
}

/** A run of one style placed in the text box, for turning a text node into single-style slide text layers. */
export interface TextPiece { text: string; style: TextStyle; align: 'left' | 'center' | 'right'; lineHeight: number; x: number; y: number; w: number; h: number }

/**
 * The node's text as single-style pieces, positioned in its box as drawn: a paragraph of one style stays whole (it
 * wraps again in a box of the same width); a paragraph mixing styles becomes one piece per line and style.
 */
export function textPieces(ctx: CanvasRenderingContext2D, node: TextNode, familyOf: (name: string) => string): TextPiece[] {
  const { lines, top } = fitText(ctx, node, familyOf)
  const pieces: TextPiece[] = []
  const same = (a: TextStyle, b: TextStyle) => JSON.stringify(a) === JSON.stringify(b)
  let y = top
  for (const [index, paragraph] of node.content.entries()) {
    const own = lines.filter(line => line.paragraph === index)
    const height = own.reduce((sum, line) => sum + line.height, 0)
    const styled = own.flatMap(line => line.segments)
    const { align, lineHeight } = paragraph.style
    if (styled.length && paragraph.runs.every(run => same(run.style, paragraph.runs[0].style))) {
      pieces.push({ text: paragraph.runs.map(run => run.text).join(''), style: styled[0].style, align, lineHeight, x: 0, y, w: node.box.width, h: height })
      y += height
    } else for (const line of own) {
      let x = line.align === 'center' ? (node.box.width - line.width) / 2 : line.align === 'right' ? node.box.width - line.width : 0
      for (const part of line.segments) {
        const text = part.text.trimStart()
        setFont(ctx, part.style, familyOf)
        const lead = part.width - ctx.measureText(text).width
        const width = ctx.measureText(text.trimEnd()).width
        // A little room so the piece never wraps again in its own box.
        if (text.trim()) pieces.push({ text: text.trimEnd(), style: part.style, align: 'left', lineHeight, x: x + lead, y, w: Math.ceil(width * 1.04) + 4, h: line.height })
        x += part.width
      }
      y += line.height
    }
  }
  return pieces
}

/** Whether `shape` marks the last line of `text` (a highlight, smaller than the text's box) rather than wrapping all of it (a label or button). */
export const marksLastLine = (shape: ShapeNode, text: TextNode): boolean => shape.size.height < text.size.height

/** Whether a shape that marks the last line is an underline (lower than 60 % of a line) rather than a highlight behind it. */
export function isUnderline(shape: ShapeNode, text: TextNode): boolean {
  const last = text.content[text.content.length - 1]
  return marksLastLine(shape, text) && shape.size.height < Math.max(...last.runs.map(run => run.style.fontSize)) * last.style.lineHeight * 0.6
}

/** Room either side of centred text, in ems of its size; a round end needs part of its radius too. */
const HUG_ROOM = { line: 0.14, label: 0.8, radius: 0.45 }

/**
 * The page with every shape that hugs a text (`hug.textId`) sized to the words now in it: a highlight behind the
 * heading's last paragraph, or a label's or button's box. Room at the sides is as designed (text left or right), or in
 * proportion to the letters (centred). A heading with a highlight is bottom-aligned, so the highlight keeps its place
 * and grows upwards; one drawn lower than 60 % of a line is an underline and stays on the last line. Without words, or
 * with no last paragraph set apart, the shape is hidden.
 */
export function hugShapes(ctx: CanvasRenderingContext2D, page: DesignPage, familyOf: (name: string) => string): DesignPage {
  const children = page.children.map((shape): DesignNode => {
    const textId = shape.type === 'shape' ? shape.data?.carousely?.hug?.textId : undefined
    const text = textId ? page.children.find((node): node is TextNode => node.type === 'text' && node.id === textId) : undefined
    if (shape.type !== 'shape' || !text) return shape
    const marks = marksLastLine(shape, text)
    const last = text.content.length - 1
    const words = (marks ? text.content.slice(last) : text.content).flatMap(paragraph => paragraph.runs.map(run => run.text)).join('').trim()
    if (text.hidden || !words || (marks && last === 0)) return { ...shape, hidden: true }

    const { lines } = fitText(ctx, text, familyOf)
    const { lineHeight, align } = text.content[last].style
    const designed = Math.max(...text.content[last].runs.map(run => run.style.fontSize))
    const own = marks ? lines.filter(line => line.paragraph === last) : lines
    const underline = isUnderline(shape, text)
    const covered = underline ? own.slice(-1) : own
    const size = Math.max(...own.flatMap(line => line.segments.map(part => part.style.fontSize)))
    const width = Math.max(...covered.map(line => line.width))
    const box = { left: text.transform.x, right: text.transform.x + text.size.width, bottom: text.transform.y + text.size.height }
    const room = align === 'left' ? box.left - shape.transform.x
      : align === 'right' ? shape.transform.x + shape.size.width - box.right : marks ? Math.max(size * HUG_ROOM.line, Math.min(shape.cornerRadius, shape.size.height / 2) * HUG_ROOM.radius) : size * HUG_ROOM.label
    const x = align === 'left' ? box.left : align === 'right' ? box.right - width : (box.left + box.right - width) / 2
    const scale = size / designed
    const extra = (shape.size.height - (underline ? 0 : designed * lineHeight)) * scale
    const height = marks ? (underline ? 0 : covered.reduce((sum, line) => sum + line.height, 0)) + extra : shape.size.height
    const y = marks ? box.bottom + (shape.transform.y + shape.size.height - box.bottom) * scale - height : shape.transform.y
    return { ...shape, transform: { ...shape.transform, x: x - room, y }, size: { width: width + room * 2, height } }
  })
  return { ...page, children }
}

function drawText(ctx: CanvasRenderingContext2D, node: TextNode, familyOf: (name: string) => string) {
  const fitted = fitText(ctx, node, familyOf)
  const lines = fitted.lines
  let top = fitted.top
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  for (const line of lines) {
    let x = line.align === 'center' ? (node.box.width - line.width) / 2 : line.align === 'right' ? node.box.width - line.width : 0
    const y = top + (line.height - line.ascent - line.descent) / 2 + line.ascent
    ctx.direction = line.direction
    for (const part of line.segments) {
      setFont(ctx, part.style, familyOf)
      if (part.style.fill.type === 'image') throw new Error('image_text_fill_not_supported')
      ctx.fillStyle = paintStyle(ctx, part.style.fill, node.box.width, node.box.height)
      ctx.fillText(part.text, x, y)
      if (part.style.underline) ctx.fillRect(x, y + part.style.fontSize * 0.1, part.width, Math.max(1, part.style.fontSize * 0.06))
      x += part.width
    }
    top += line.height
  }
}

type FadeEffect = Extract<Effect, { kind: 'fade' }>
const effectOf = <K extends Effect['kind']>(node: DesignNode, kind: K) =>
  node.effects?.find((effect): effect is Extract<Effect, { kind: K }> => effect.kind === kind)

/** Where a fade's alpha ramp runs in the node's local box: opaque at `start`, transparent at `end`, padded either side. */
export type FadeGeometry =
  | { kind: 'linear'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'radial'; cx: number; cy: number; r0: number; r1: number }

export function fadeGeometry(fade: Pick<FadeEffect, 'type' | 'angle' | 'start' | 'end'>, w: number, h: number): FadeGeometry {
  // The same gradient line as a Paint gradient (design angle + 90 = CSS angle), cut down to start..end.
  const line = gradientGeometry({ kind: fade.type, angle: fade.angle + 90 }, { x: 0, y: 0, w, h })
  if (line.kind === 'radial') return { kind: 'radial', cx: line.cx, cy: line.cy, r0: line.r * fade.start, r1: line.r * fade.end }
  const at = (f: number) => [line.x0 + (line.x1 - line.x0) * f, line.y0 + (line.y1 - line.y0) * f]
  const [x0, y0] = at(fade.start)
  const [x1, y1] = at(fade.end)
  return { kind: 'linear', x0, y0, x1, y1 }
}

/** The alpha a fade leaves at local point (x, y), as the canvas gradient paints it. */
export function fadeAlpha(fade: Pick<FadeEffect, 'type' | 'angle' | 'start' | 'end'>, w: number, h: number, x: number, y: number): number {
  const g = fadeGeometry(fade, w, h)
  const t = g.kind === 'radial' ? (Math.hypot(x - g.cx, y - g.cy) - g.r0) / (g.r1 - g.r0)
    : ((x - g.x0) * (g.x1 - g.x0) + (y - g.y0) * (g.y1 - g.y0)) / ((g.x1 - g.x0) ** 2 + (g.y1 - g.y0) ** 2)
  return 1 - Math.min(1, Math.max(0, t))
}

/** Canvas filters and shadows ignore the transform, so blur radii are scaled to stay the same size at any zoom. */
function deviceScale(ctx: CanvasRenderingContext2D): number {
  const m = typeof ctx.getTransform === 'function' ? ctx.getTransform() : undefined
  return m && typeof m.a === 'number' ? Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1 : 1
}

/** Adds a filter to whatever is already active (an enclosing group's blur, say) instead of replacing it. */
const withFilter = (current: unknown, extra: string) => typeof current === 'string' && current && current !== 'none' ? `${current} ${extra}` : extra

function nodeTransform(ctx: CanvasRenderingContext2D, node: DesignNode) {
  const { width: w, height: h } = node.size
  const t = node.transform
  ctx.translate(t.x + w * t.scaleX / 2, t.y + h * t.scaleY / 2)
  ctx.rotate(t.rotation * Math.PI / 180)
  ctx.scale(t.scaleX, t.scaleY)
  ctx.translate(-w / 2, -h / 2)
}

/** Redraws what is already on the canvas, blurred, inside the current path (the shape's outline). */
function blurBackdrop(ctx: CanvasRenderingContext2D, rule: CanvasFillRule, radius: number) {
  const scale = deviceScale(ctx)
  ctx.save()
  ctx.clip(rule)
  // Back to device pixels, where the canvas is drawn 1:1. Multiplying by the inverse (not setTransform) keeps the clip in
  // every engine; Skia-based canvases drop a rotated or scaled clip on setTransform.
  const m = ctx.getTransform?.()
  if (m?.inverse) { const i = m.inverse(); ctx.transform(i.a, i.b, i.c, i.d, i.e, i.f) } else ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.shadowColor = 'rgba(0,0,0,0)'
  ctx.filter = `blur(${radius * scale}px)`
  ctx.drawImage(ctx.canvas, 0, 0)
  ctx.restore()
}

const hasBackdrop = (node: DesignNode): boolean =>
  !!effectOf(node, 'backdropBlur') || (node.type === 'group' && node.children.some(hasBackdrop))

/**
 * Draws the node alone into a layer covering its device-space area (plus room for its shadow, blur and stroke), masks
 * the layer with the fade's alpha ramp and composites it back, so the fade holds for images, shapes, text and groups.
 */
function drawFaded(ctx: CanvasRenderingContext2D, node: DesignNode, fade: FadeEffect,
  draw: (ctx: CanvasRenderingContext2D, node: DesignNode, faded: boolean) => void) {
  const canvas = ctx.canvas
  const { width: w, height: h } = node.size
  const base = ctx.getTransform()
  ctx.save()
  nodeTransform(ctx, node)
  const local = ctx.getTransform()
  ctx.restore()
  let left = 0, top = 0, right = canvas.width, bottom = canvas.height
  // Group children may sit outside the group's box, so a group keeps the whole canvas.
  if (node.type !== 'group') {
    const stroke = node.type === 'shape' && node.stroke ? node.stroke.width : 0
    const shadow = effectOf(node, 'shadow')
    const blur = effectOf(node, 'blur')
    const margin = 2 + (shadow ? Math.abs(shadow.dx) + Math.abs(shadow.dy) + shadow.blur * 2 : 0) + (blur ? blur.radius * deviceScale(ctx) * 3 : 0)
    const corners = [[-stroke, -stroke], [w + stroke, -stroke], [-stroke, h + stroke], [w + stroke, h + stroke]]
      .map(([x, y]) => local.transformPoint({ x, y }))
    left = Math.max(left, Math.floor(Math.min(...corners.map(p => p.x)) - margin))
    top = Math.max(top, Math.floor(Math.min(...corners.map(p => p.y)) - margin))
    right = Math.min(right, Math.ceil(Math.max(...corners.map(p => p.x)) + margin))
    bottom = Math.min(bottom, Math.ceil(Math.max(...corners.map(p => p.y)) + margin))
  }
  if (right <= left || bottom <= top) return
  const layer = new OffscreenCanvas(right - left, bottom - top)
  const off = layer.getContext('2d') as unknown as CanvasRenderingContext2D | null
  if (!off) throw new Error('canvas_unavailable')
  // A backdrop blur inside the fade needs what lies behind it; drawing the same pixels back over them changes nothing.
  if (hasBackdrop(node)) off.drawImage(canvas, left, top, right - left, bottom - top, 0, 0, right - left, bottom - top)
  off.setTransform(base.a, base.b, base.c, base.d, base.e - left, base.f - top)
  draw(off, node, true)
  off.setTransform(local.a, local.b, local.c, local.d, local.e - left, local.f - top)
  const g = fadeGeometry(fade, w, h)
  const ramp = g.kind === 'radial' ? off.createRadialGradient(g.cx, g.cy, g.r0, g.cx, g.cy, g.r1) : off.createLinearGradient(g.x0, g.y0, g.x1, g.y1)
  ramp.addColorStop(0, 'rgba(0,0,0,1)')
  ramp.addColorStop(1, 'rgba(0,0,0,0)')
  const inverse = off.getTransform().inverse()
  const area = [[0, 0], [layer.width, 0], [0, layer.height], [layer.width, layer.height]].map(([x, y]) => inverse.transformPoint({ x, y }))
  const xs = area.map(p => p.x), ys = area.map(p => p.y)
  off.globalCompositeOperation = 'destination-in'
  off.fillStyle = ramp
  off.fillRect(Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) - Math.min(...xs) + 2, Math.max(...ys) - Math.min(...ys) + 2)
  // The enclosing groups' opacity, shadow and filter apply to the composited layer, as they would to the node itself.
  ctx.save()
  const inverseBase = base.inverse()
  ctx.transform(inverseBase.a, inverseBase.b, inverseBase.c, inverseBase.d, inverseBase.e, inverseBase.f)
  ctx.drawImage(layer, left, top)
  ctx.restore()
}

export function drawDesignPage(ctx: CanvasRenderingContext2D, page: DesignPage, images: DesignImages, familyOf: (name: string) => string): void {
  const draw = (ctx: CanvasRenderingContext2D, node: DesignNode, faded = false) => {
    if (node.hidden) return
    const fade = faded ? undefined : effectOf(node, 'fade')
    if (fade) { drawFaded(ctx, node, fade, draw); return }
    ctx.save()
    try {
      const { width: w, height: h } = node.size
      nodeTransform(ctx, node)
      ctx.globalAlpha *= node.opacity
      const shadow = effectOf(node, 'shadow')
      if (shadow) {
        ctx.shadowColor = colorCss({ srgb: { ...shadow.color.srgb, a: shadow.color.srgb.a * shadow.opacity } })
        ctx.shadowBlur = shadow.blur; ctx.shadowOffsetX = shadow.dx; ctx.shadowOffsetY = shadow.dy
      }
      const blur = effectOf(node, 'blur')
      if (blur && blur.radius > 0) ctx.filter = withFilter(ctx.filter, `blur(${blur.radius * deviceScale(ctx)}px)`)
      if (node.type === 'group') { node.children.forEach(child => draw(ctx, child)); return }
      if (node.type === 'text') { drawText(ctx, node, familyOf); return }
      if (node.type === 'image') { ctx.beginPath(); ctx.rect(0, 0, w, h); fillPath(ctx, node.fill, w, h, images); return }
      shapePath(ctx, node)
      const rule = node.kind === 'path' ? 'nonzero' : shapeFillRule(node.kind)
      const backdrop = effectOf(node, 'backdropBlur')
      if (backdrop && backdrop.radius > 0) blurBackdrop(ctx, rule, backdrop.radius)
      if (shapeFilled(node)) fillPath(ctx, node.fill, w, h, images, rule)
      if (node.stroke && node.stroke.width > 0) {
        const style = strokeStyle(node.stroke.dash, node.stroke.width, node.kind)
        ctx.strokeStyle = colorCss(node.stroke.color); ctx.lineWidth = node.stroke.width
        ctx.lineCap = style.cap; ctx.lineJoin = style.join; ctx.setLineDash(style.segments)
        ctx.stroke()
      }
    } finally { ctx.restore() }
  }
  ctx.save()
  try {
    ctx.clearRect(0, 0, page.width, page.height)
    ctx.beginPath(); ctx.rect(0, 0, page.width, page.height); ctx.clip()
    fillPath(ctx, page.background, page.width, page.height, images)
    page.children.forEach(node => draw(ctx, node))
  } finally { ctx.restore() }
}
