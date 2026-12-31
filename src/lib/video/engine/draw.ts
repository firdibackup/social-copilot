/**
 * One frame of a project. The preview and the server render call this same function, so they look the same. It
 * draws to the whole canvas of `ctx`, whatever its size: everything in the doc is a fraction of it.
 */
import { textUnit, type Clip, type Component, type Crop, type Look, type Media, type Overlay, type Shape, type TextItem, type VideoDoc } from '../doc'
import { CLEAR, componentsIn, contentsDoc } from '../nested'
import { clamp, itemState, lerp } from './anim'
import { drawCaptions } from './captions'
import { drawSuperGround } from './supers'
import { motionSpanOf } from './edit'
import { layered, type Layered } from './layout'
import { drawOrder, isLayered } from './layers'
import { gradeCanvas, gradeOf } from './grade'
import { hasLook, lookFilter, paintLook, supportsFilter } from './look'
import { measureClips, type PaintPicture } from './measure'
import { drawScrim } from './scrim'
import { drawShape } from './shape'
import { isSoft } from './soft'
import { innerSources, resolveSources, type DrawSources, type Picture, type Sources } from './sources'
import { directed, graphemes } from './scripts'
import { isIcon, traceIcon, type IconId } from './icons'
import { bubbleReach, paintBubble, paintWords, passing, placeDrawing, sayAt, sayStep, wordRows } from './styled'
import { baselineIn, paintLine, roundedRect, applyFace, setText, textWidth, type Paint } from './text'
import { activeClips, clipLocalMs, clipSpans, innerTimeMs, isVisible, sourceTimeMs, type ClipSpan } from './time'
import { hasEffects, shaderOf } from './fx/shader'
import { drawTransition } from './transitions'

const MOTION_ZOOM = 0.15
const PAN = 0.12
/** Where a scene's title starts, as a share of the height: a frame's `top` is measured from it on a 9:16 picture. */
const TITLE_AT = 0.2

/** Widest canvas a blurred clip is made on. A fixed size, so the preview and the render blur alike. */
const BLUR_WIDE = 540
const BLUR_NARROW = 135
/** Blur radius at `blur: 100`, as a fraction of the canvas width. */
const BLUR_MOST = 0.04

/** A colour, or a gradient between two that turns and slides slowly with the time of the video. */
function colorFill(ctx: CanvasRenderingContext2D, media: Extract<Media, { kind: 'color' }>, atMs: number, x: number, y: number, width: number, height: number) {
  if (!media.to) return media.color
  const angle = Math.PI * (0.35 + 0.15 * Math.sin(atMs / 3800))
  const reach = (Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * height) / 2
  const slide = 0.18 * Math.sin(atMs / 2700) * reach
  const dx = Math.cos(angle)
  const dy = Math.sin(angle)
  const cx = x + width / 2 + dx * slide
  const cy = y + height / 2 + dy * slide
  const gradient = ctx.createLinearGradient(cx - dx * reach, cy - dy * reach, cx + dx * reach, cy + dy * reach)
  gradient.addColorStop(0, media.color)
  gradient.addColorStop(1, media.to)
  return gradient
}

const pictureOf = (sources: Sources, media: Media, localMs: number): Picture | null =>
  media.kind === 'image' ? sources.picture(media.assetId, null)
    : media.kind === 'video' ? sources.picture(media.assetId, sourceTimeMs(media, localMs))
      : media.kind === 'group' ? componentPicture(sources, media, localMs)
        : null

/** A component drawn as a frame of its own, clear where nothing lies in it. */
function componentPicture(sources: Sources, media: Component, localMs: number): Picture {
  const { width, height, ratio } = sources.frame
  const own = sources.scratch('component', width, height)
  own.ctx.clearRect(0, 0, own.width, own.height)
  drawLayers(own.ctx, contentsDoc(media, ratio), innerTimeMs(media, localMs), innerSources(sources), own.width, own.height)
  return { image: own.canvas, width: own.width, height: own.height }
}

/** What is under everything: the colour of the project, or nothing in a component. */
function ground(ctx: CanvasRenderingContext2D, doc: VideoDoc, W: number, H: number) {
  if (doc.background === CLEAR) return ctx.clearRect(0, 0, W, H)
  ctx.fillStyle = doc.background
  ctx.fillRect(0, 0, W, H)
}

/** A picture without the sides its owner cut off, and `media` under a name of its own for what is kept of a still. */
function cropped<M extends Media>(sources: Sources, media: M, picture: Picture, crop?: Crop): { media: M; picture: Picture } {
  if (!crop || media.kind === 'color' || media.kind === 'adjust') return { media, picture }
  const width = picture.width * (1 - crop.left - crop.right)
  const height = picture.height * (1 - crop.top - crop.bottom)
  const fit = Math.min(1, 2160 / Math.max(width, height))
  const still = media.kind === 'image'
  const name = 'assetId' in media ? `${media.assetId}|${JSON.stringify(crop)}` : ''
  const made = sources.scratch(still ? `crop:${name}` : 'crop:frame', width * fit, height * fit)
  const tag = still ? `${sources.epoch}` : ''
  if (!tag || made.tag !== tag) {
    made.ctx.clearRect(0, 0, made.width, made.height)
    made.ctx.drawImage(picture.image, picture.width * crop.left, picture.height * crop.top, width, height, 0, 0, made.width, made.height)
    made.tag = tag
  }
  return { media: 'assetId' in media ? { ...media, assetId: name } : media, picture: { image: made.canvas, width: made.width, height: made.height } }
}

/**
 * A still picture with its filter applied once and kept; video frames are filtered as they are drawn. A colour look
 * is worked out pixel by pixel on a copy no larger than `largest`, the size the picture is shown at.
 */
function filtered(sources: Sources, media: Media, picture: Picture, look: Look, ctx: CanvasRenderingContext2D, largest: number): { picture: Picture; filter: string } {
  const filter = supportsFilter(ctx) ? lookFilter(look) : ''
  const grade = gradeOf(look)
  if (grade && media.kind !== 'color') {
    const fit = Math.min(1, largest / picture.width)
    const still = media.kind === 'image'
    const made = sources.scratch(still ? `grade:${media.assetId}|${filter}|${JSON.stringify(grade)}|${Math.round(largest)}` : 'grade:frame', picture.width * fit, picture.height * fit)
    const tag = still ? `${sources.epoch}` : ''
    if (!tag || made.tag !== tag) {
      made.ctx.save()
      made.ctx.clearRect(0, 0, made.width, made.height)
      if (filter) made.ctx.filter = filter
      made.ctx.drawImage(picture.image, 0, 0, made.width, made.height)
      made.ctx.restore()
      gradeCanvas(made.ctx, made.width, made.height, grade)
      made.tag = tag
    }
    return { picture: { image: made.canvas, width: made.width, height: made.height }, filter: '' }
  }
  if (!filter || media.kind !== 'image') return { picture, filter }
  const fit = Math.min(1, 2160 / Math.max(picture.width, picture.height))
  const scratch = sources.scratch(`look:${media.assetId}|${filter}`, picture.width * fit, picture.height * fit)
  if (scratch.tag !== filter) {
    scratch.ctx.save()
    scratch.ctx.clearRect(0, 0, scratch.width, scratch.height)
    scratch.ctx.filter = filter
    scratch.ctx.drawImage(picture.image, 0, 0, scratch.width, scratch.height)
    scratch.ctx.restore()
    scratch.tag = filter
  }
  return { picture: { image: scratch.canvas, width: scratch.width, height: scratch.height }, filter: '' }
}

function place(ctx: CanvasRenderingContext2D, picture: Picture, x: number, y: number, width: number, height: number, filter: string) {
  if (!filter) return ctx.drawImage(picture.image, x, y, width, height)
  ctx.save()
  ctx.filter = filter
  ctx.drawImage(picture.image, x, y, width, height)
  ctx.restore()
}

/**
 * Where a cropped picture starts on one axis: the focus point as near the middle as covering allows. A pan moves
 * it from `+travel/2` to `-travel/2` as `t` goes 0 to 1.
 */
function coverStart(frame: number, size: number, focus: number, travel: number, t: number): number {
  if (size <= frame) return (frame - size) / 2
  const centred = clamp(frame / 2 - focus * size, frame - size, 0)
  if (!travel) return centred
  const half = Math.min(Math.abs(travel), size - frame) / 2
  return clamp(centred, frame - size + half, -half) + Math.sign(travel) * half * (1 - 2 * t)
}

/** The blurred copy behind a picture that is shown whole. For a still picture it is made once and then copied. */
function drawBlurred(ctx: CanvasRenderingContext2D, sources: Sources, clip: Clip, picture: Picture, W: number, H: number) {
  const still = clip.media.kind === 'image' ? `${clip.media.assetId}|${JSON.stringify(clip.look)}|${W}x${H}|${sources.epoch}` : ''
  const whole = still ? sources.scratch(`blurred:${clip.id}`, W, H) : null
  if (whole && whole.tag === still) {
    ctx.drawImage(whole.canvas, 0, 0, W, H)
    return
  }
  const small = sources.scratch('blur:small', W / 16, H / 16)
  const scale = Math.max(small.width / picture.width, small.height / picture.height) * 1.1
  const width = picture.width * scale
  const height = picture.height * scale
  small.ctx.save()
  small.ctx.clearRect(0, 0, small.width, small.height)
  if (supportsFilter(small.ctx)) small.ctx.filter = `blur(2px) ${lookFilter(clip.look)}`.trim()
  small.ctx.drawImage(picture.image, (small.width - width) / 2, (small.height - height) / 2, width, height)
  small.ctx.restore()
  const grade = gradeOf(clip.look)
  if (grade) gradeCanvas(small.ctx, small.width, small.height, grade)
  const mid = sources.scratch('blur:mid', W / 4, H / 4)
  mid.ctx.drawImage(small.canvas, 0, 0, mid.width, mid.height)
  const target = whole?.ctx ?? ctx
  target.drawImage(mid.canvas, 0, 0, W, H)
  target.save()
  target.fillStyle = 'rgba(0,0,0,0.28)'
  target.fillRect(0, 0, W, H)
  target.restore()
  if (whole) {
    whole.tag = still
    ctx.drawImage(whole.canvas, 0, 0, W, H)
  }
}

function drawClip(ctx: CanvasRenderingContext2D, doc: VideoDoc, span: ClipSpan, atMs: number, sources: Sources, W: number, H: number, drawn?: Picture | null) {
  const whole = span.clip
  const localMs = clipLocalMs(whole, atMs - span.startMs)
  ground(ctx, doc, W, H)
  if (whole.media.kind === 'color') {
    ctx.fillStyle = colorFill(ctx, whole.media, atMs, 0, 0, W, H)
    ctx.fillRect(0, 0, W, H)
    return
  }
  const loaded = drawn ?? pictureOf(sources, whole.media, localMs)
  if (!loaded) return
  if (hasEffects(whole.effects)) {
    const plain = sources.scratch('fx:clip', W, H)
    drawClip(plain.ctx, doc, { ...span, clip: { ...whole, effects: undefined } }, atMs, sources, W, H, loaded)
    ctx.drawImage(sources.shade('clip', plain, shaderOf(whole.effects, W, H, H, localMs / 1000)) ?? plain.canvas, 0, 0, W, H)
    return
  }
  const { media, picture } = cropped(sources, whole.media, loaded, whole.crop)
  const clip = whole.crop ? { ...whole, media } : whole
  // A wide picture already fits a wide video: the frame is for upright and square ones.
  if (clip.frame && clip.fit === 'cover' && W <= H) drawFramed(ctx, doc, clip, clip.frame, picture, localMs, atMs, sources, W, H)
  else paint(ctx, doc, clip, picture, localMs, sources, W, H)
}

const paint = (ctx: CanvasRenderingContext2D, doc: VideoDoc, clip: Clip, picture: Picture, localMs: number, sources: Sources, W: number, H: number) =>
  clip.look.blur ? drawSoft(ctx, doc, clip, picture, localMs, sources, W, H) : drawPicture(ctx, clip, picture, localMs, sources, W, H)

/** How dark the film behind a frame is, as much as one behind a card. */
const BEHIND_SHADE = 'rgba(0,0,0,0.6)'

/**
 * A picture large in a frame, moving inside it: what a wide photo gets instead of blurred bands. Around it a darkened
 * film, or the brand's colours. Its upper edge keeps the title's room above it.
 */
function drawFramed(ctx: CanvasRenderingContext2D, doc: VideoDoc, clip: Clip, frame: NonNullable<Clip['frame']>, picture: Picture, localMs: number, atMs: number, sources: Sources, W: number, H: number) {
  const { color, to, accent, aspect, top } = frame
  ctx.fillStyle = colorFill(ctx, { kind: 'color', color, to }, atMs, 0, 0, W, H)
  ctx.fillRect(0, 0, W, H)
  const behind = frame.film && pictureOf(sources, frame.film, localMs)
  if (behind) {
    const scale = Math.max(W / behind.width, H / behind.height)
    const [width, height] = [behind.width * scale, behind.height * scale]
    ctx.drawImage(behind.image, (W - width) / 2, (H - height) / 2, width, height)
    ctx.fillStyle = BEHIND_SHADE
    ctx.fillRect(0, 0, W, H)
  }
  // Words are sized by the width, so on a squarer picture the title takes more of the height.
  const above = (TITLE_AT + (top - TITLE_AT) * (0.5 + (8 / 9) * (W / H))) * H
  const most = H * 0.93 - above
  const width = Math.min(W * 0.9, most * aspect)
  const height = width / aspect
  const x = (W - width) / 2
  // A low frame sits towards the title, not at the bottom of its room.
  const y = above + Math.min((most - height) / 2, H * 0.07)
  const corner = Math.min(W, H) * 0.028
  const late = clamp(localMs / clip.durationMs, 0, 1)

  // Reels made before the ornaments went keep theirs.
  if (!frame.plain) {
    ctx.save()
    ctx.globalAlpha *= 0.16
    ctx.fillStyle = accent
    ctx.beginPath()
    ctx.arc(x + width * (0.86 + 0.08 * late), y + height + H * (0.02 - 0.03 * late), Math.min(W, H) * 0.3, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()

    // A card in the accent, a little askew behind the picture.
    ctx.save()
    ctx.translate(x + width / 2, y + height / 2)
    ctx.rotate(((-2.6 + 1.2 * late) * Math.PI) / 180)
    ctx.fillStyle = accent
    roundedRect(ctx, -width / 2, -height / 2, width, height, corner)
    ctx.fill()
    ctx.restore()
  }

  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,0.45)'
  ctx.shadowBlur = Math.min(W, H) * 0.045
  ctx.shadowOffsetY = Math.min(W, H) * 0.018
  ctx.fillStyle = color
  roundedRect(ctx, x, y, width, height, corner)
  ctx.fill()
  ctx.restore()

  ctx.save()
  roundedRect(ctx, x, y, width, height, corner)
  ctx.clip()
  ctx.translate(x, y)
  paint(ctx, doc, clip, picture, localMs, sources, width, height)
  ctx.restore()
}

/**
 * A blurred clip is drawn small, blurred there and drawn back large: cheap enough for the preview. The sharp small
 * copy lies underneath, so the blur does not fade out towards the edges.
 */
function drawSoft(ctx: CanvasRenderingContext2D, doc: VideoDoc, clip: Clip, picture: Picture, localMs: number, sources: Sources, W: number, H: number) {
  const blur = clamp(clip.look.blur ?? 0, 0, 100)
  const canFilter = supportsFilter(ctx)
  const wide = clamp(1 / (blur * BLUR_MOST / 100) * 4, BLUR_NARROW, BLUR_WIDE) / (canFilter ? 1 : 4)
  const small = sources.scratch('soft:sharp', wide, wide * H / W)
  small.ctx.save()
  ground(small.ctx, doc, small.width, small.height)
  drawPicture(small.ctx, clip, picture, localMs, sources, small.width, small.height)
  small.ctx.restore()
  ctx.drawImage(small.canvas, 0, 0, W, H)
  if (!canFilter) return
  const soft = sources.scratch('soft:blurred', small.width, small.height)
  soft.ctx.save()
  soft.ctx.clearRect(0, 0, soft.width, soft.height)
  soft.ctx.filter = `blur(${(blur / 100 * BLUR_MOST * small.width).toFixed(2)}px)`
  soft.ctx.drawImage(small.canvas, 0, 0)
  soft.ctx.restore()
  ctx.drawImage(soft.canvas, 0, 0, W, H)
}

function drawPicture(ctx: CanvasRenderingContext2D, clip: Clip, picture: Picture, localMs: number, sources: Sources, W: number, H: number) {
  const { from, to } = motionSpanOf(clip)
  const t = lerp(from, to, localMs / clip.durationMs)
  const motion = clip.motion
  // A pan needs room to move into: the picture is grown for it, unless a wider one brings its own.
  // In a frame the picture is cropped to it already, so it moves in by half as much.
  const reach = clip.frame ? MOTION_ZOOM / 2 : MOTION_ZOOM
  // Only a picture much wider than its place can pan across itself; in a wide video the same one has no room.
  const own = clip.travel !== undefined && picture.width * H > picture.height * W * (1 + PAN) ? clip.travel : null
  const grow = motion === 'none' ? 1 : motion === 'zoomIn' ? 1 + reach * t : motion === 'zoomOut' ? 1 + reach * (1 - t) : own !== null ? 1 : 1 + reach
  const travel = own ?? PAN
  // +1 moves the picture left or up.
  const panX = (motion === 'panLeft' ? 1 : motion === 'panRight' ? -1 : 0) * (clip.flipX ? -1 : 1)
  const panY = (motion === 'panUp' ? 1 : motion === 'panDown' ? -1 : 0) * (clip.flipY ? -1 : 1)
  const cover = clip.fit === 'cover'
  const scale = (cover ? Math.max : Math.min)(W / picture.width, H / picture.height) * clamp(clip.zoom, 0.2, 6) * grow
  const width = picture.width * scale
  const height = picture.height * scale
  const x = cover ? coverStart(W, width, clip.focus.x, panX * W * travel, t) : (W - width) / 2 + panX * W * (PAN / 3) * (1 - 2 * t)
  const y = cover ? coverStart(H, height, clip.focus.y, panY * H * travel, t) : (H - height) / 2 + panY * H * (PAN / 3) * (1 - 2 * t)

  if (clip.fit === 'blur') drawBlurred(ctx, sources, clip, picture, W, H)
  const ready = filtered(sources, clip.media, picture, clip.look, ctx, width / grow * (1 + reach))
  ctx.save()
  if (clip.flipX) {
    ctx.translate(W, 0)
    ctx.scale(-1, 1)
  }
  if (clip.flipY) {
    ctx.translate(0, H)
    ctx.scale(1, -1)
  }
  place(ctx, ready.picture, x, y, width, height, ready.filter)
  if (hasLook(clip.look)) {
    const left = Math.max(0, x)
    const top = Math.max(0, y)
    paintLook(ctx, clip.look, { x: left, y: top, width: Math.min(W, x + width) - left, height: Math.min(H, y + height) - top })
  }
  ctx.restore()
}

/** Everything drawn so far, with the look and the effects of an adjustment layer over it. */
function adjusted(ctx: CanvasRenderingContext2D, { id, look, effects }: Overlay, localMs: number, sources: Sources, W: number, H: number): CanvasImageSource {
  const made = sources.scratch('adjust', W, H)
  const s = made.ctx
  const draw = () => s.drawImage(ctx.canvas, 0, 0, W, H)
  s.save()
  s.clearRect(0, 0, W, H)
  if (supportsFilter(s)) s.filter = lookFilter(look) || 'none'
  draw()
  if (supportsFilter(s)) s.filter = 'none'
  const grade = gradeOf(look)
  if (grade) gradeCanvas(s, W, H, grade)
  if (hasLook(look)) {
    paintLook(s, look, { x: 0, y: 0, width: W, height: H })
    s.globalCompositeOperation = 'destination-in'
    draw()
  }
  s.restore()
  return (hasEffects(effects) && sources.shade(id, made, shaderOf(effects, W, H, H, Math.max(0, localMs) / 1000))) || made.canvas
}

/** The corners and the line of a shape on a canvas of its own, as large as they are on one of `W` × `H`. */
const shapeAlone = ({ radius }: Overlay, shape: Shape, W: number, H: number, own: { width: number; height: number }): Pick<Overlay, 'radius' | 'shape'> => ({
  radius: (radius * W) / own.width,
  shape: { ...shape, ...(shape.line && { line: { ...shape.line, width: (shape.line.width * textUnit(W, H)) / textUnit(own.width, own.height) } }) },
})

function drawOverlay(ctx: CanvasRenderingContext2D, item: Overlay, atMs: number, sources: Sources, W: number, H: number) {
  const localMs = atMs - item.startMs
  const state = itemState(item, localMs)
  const width = item.width * W
  const height = item.height * H
  if (state.opacity <= 0 || state.scale <= 0 || width < 1 || height < 1) return
  const under = item.media.kind === 'adjust' ? adjusted(ctx, item, localMs, sources, W, H) : null
  ctx.save()
  ctx.globalAlpha *= clamp(state.opacity, 0, 1)
  ctx.translate(state.x * W, state.y * H)
  ctx.rotate((state.rotation * Math.PI) / 180)
  ctx.scale(state.scale, state.scale)
  if (item.blend) ctx.globalCompositeOperation = item.blend
  if (state.reveal < 1) {
    ctx.beginPath()
    ctx.rect(-width / 2, -height / 2, width * state.reveal, height)
    ctx.clip()
  }
  if (state.wipe) {
    ctx.beginPath()
    ctx.rect(width * (state.wipe[0] - 0.5), -height / 2, width * (state.wipe[1] - state.wipe[0]), height)
    ctx.clip()
  }
  if (item.radius > 0 && !item.shape) {
    roundedRect(ctx, -width / 2, -height / 2, width, height, item.radius * W)
    ctx.clip()
  }
  const moving = passing(state)
  if (under) {
    // Its box only says where: what is seen in it stays where it was.
    ctx.beginPath()
    ctx.rect(-width / 2, -height / 2, width, height)
    ctx.clip()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(under, 0, 0, W, H)
  } else if (hasEffects(item.effects) || moving.length) {
    // As large as it is seen, but never larger than the video.
    const res = Math.min(1, W / width, H / height)
    const plain = sources.scratch(`fx:${item.id}`, Math.ceil(width * res), Math.ceil(height * res))
    plain.ctx.clearRect(0, 0, plain.width, plain.height)
    const still = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }
    drawOverlay(plain.ctx, { ...item, effects: undefined, blend: undefined, transform: still, keyframes: [], enter: 'none', exit: 'none', loop: undefined, width: 1, height: 1, radius: 0, ...(item.shape && shapeAlone(item, item.shape, W * res, H * res, plain)) }, atMs, sources, plain.width, plain.height)
    const shader = shaderOf(item.effects ?? {}, plain.width, plain.height, H * res, Math.max(0, localMs) / 1000, moving)
    ctx.drawImage(sources.shade(item.id, plain, shader) ?? plain.canvas, -width / 2, -height / 2, width, height)
  } else if (item.media.kind === 'color') {
    const fill = colorFill(ctx, item.media, atMs, -width / 2, -height / 2, width, height)
    if (item.shape) drawShape(ctx, item.shape, fill, width, height, item.radius * W, textUnit(W, H))
    else {
      ctx.fillStyle = fill
      ctx.fillRect(-width / 2, -height / 2, width, height)
    }
  } else {
    const loaded = pictureOf(sources, item.media, localMs)
    if (loaded) {
      const { media, picture } = cropped(sources, item.media, loaded, item.crop)
      const scale = Math.max(width / picture.width, height / picture.height)
      const pw = picture.width * scale
      const ph = picture.height * scale
      const boxed = pw > width + 0.5 || ph > height + 0.5
      if (boxed) {
        ctx.beginPath()
        ctx.rect(-width / 2, -height / 2, width, height)
        ctx.clip()
      }
      if (!hasLook(item.look)) {
        ctx.drawImage(picture.image, -pw / 2, -ph / 2, pw, ph)
      } else {
        // Looked at on a canvas of its own, so a sticker's see-through parts stay see-through.
        const own = sources.scratch(`overlay:${item.id}`, width, height)
        const tag = media.kind === 'image' ? `${media.assetId}|${JSON.stringify(item.look)}|${sources.epoch}` : ''
        if (!tag || own.tag !== tag) {
          const s = own.ctx
          const draw = () => s.drawImage(picture.image, (own.width - pw) / 2, (own.height - ph) / 2, pw, ph)
          s.save()
          s.clearRect(0, 0, own.width, own.height)
          if (supportsFilter(s)) s.filter = lookFilter(item.look) || 'none'
          draw()
          if (supportsFilter(s)) s.filter = 'none'
          const grade = gradeOf(item.look)
          if (grade) gradeCanvas(s, own.width, own.height, grade)
          paintLook(s, item.look, { x: 0, y: 0, width: own.width, height: own.height })
          s.globalCompositeOperation = 'destination-in'
          draw()
          s.restore()
          own.tag = tag
        }
        ctx.drawImage(own.canvas, -width / 2, -height / 2, width, height)
      }
    }
  }
  ctx.restore()
}

function drawText(ctx: CanvasRenderingContext2D, item: TextItem, atMs: number, sources: Sources, W: number, H: number) {
  if (!item.text.trim()) return
  const localMs = atMs - item.startMs
  const state = itemState(item, localMs, graphemes(item.text).length)
  if (state.opacity <= 0 || state.scale <= 0) return
  const { style } = item
  const unit = textUnit(W, H)
  const { size, face, block } = setText(ctx, item, sources, W, H)
  const stroke = style.stroke ? style.stroke.width * unit : 0
  const filled = block.lines.filter((line) => line.width > 0)
  const left = filled.length ? Math.min(...filled.map((line) => line.x)) : 0
  const right = filled.length ? Math.max(...filled.map((line) => line.x + line.width)) : block.width
  const middle = (left + right) / 2
  const reach = bubbleReach(style, right - left, block.height, size)
  // A blur spreads past the letters.
  const soft = [item.enter, item.exit].some((anim) => anim === 'blur' || anim === 'glitch') ? H * 0.05 : 0
  const pad = Math.ceil(size * 0.7 + stroke + soft)
  const padX = Math.max(pad, reach ? Math.ceil(reach.x - Math.min(middle, block.width - middle) + soft) + 2 : 0)
  const padY = Math.max(pad, reach ? Math.ceil(reach.down - block.height / 2 + soft) + 2 : 0)
  // Drawn large enough for its biggest keyframe, so a zoomed title stays sharp.
  const res = clamp(Math.max(item.transform.scale, ...item.keyframes.map((frame) => frame.scale ?? 1)), 1, 2)
  const total = block.lines.reduce((sum, line) => sum + graphemes(line.text).length, 0)
  const shown = state.reveal >= 1 ? total : Math.floor(state.reveal * total)
  const spoken = style.word && !item.icon && shown === total ? block.lines.flatMap((line) => line.text.split(' ').filter(Boolean)) : null
  const say = spoken && sayAt(spoken, localMs / item.durationMs)
  const scratch = sources.scratch(`text:${item.id}`, (block.width + padX * 2) * res, (block.height + padY * 2) * res)
  const tag = JSON.stringify([item.text, item.icon, item.width, style, face.font, W, H, shown, res, sources.epoch, say && sayStep(style.word!.fx, say, spoken[say.index])])
  if (scratch.tag !== tag) {
    const s = scratch.ctx
    s.save()
    s.clearRect(0, 0, scratch.width, scratch.height)
    s.scale(res, res)
    s.translate(padX, padY)
    if (style.box?.shape && filled.length) {
      paintBubble(s, style, middle, block.height / 2, right - left, block.height, size)
    } else if (style.box && !isSoft(style.box) && filled.length) {
      s.save()
      s.globalAlpha = style.box.opacity
      s.fillStyle = style.box.color
      roundedRect(s, left - size * 0.35, -size * 0.18, right - left + size * 0.7, block.height + size * 0.36, style.box.radius * unit)
      s.fill()
      s.restore()
    }
    applyFace(s, face)
    const paint: Paint = {
      color: style.color,
      stroke,
      strokeColor: style.stroke?.color ?? '#000000',
      shadow: style.shadow,
      italic: style.italic,
      scale: res,
      gradient: style.gradient,
      glow: style.glow,
    }
    if (isIcon(item.icon)) paintIcon(s, item.icon, left, size, paint)
    else if (say) paintWords(s, wordRows(s, face, block), face, block, paint, style.word!, say)
    let rest = say ? 0 : shown
    block.lines.forEach((line, i) => {
      const chars = graphemes(line.text)
      const part = chars.slice(0, Math.max(0, rest)).join('')
      rest -= chars.length
      if (!part) return
      const shownPart = directed(part, line.rtl)
      // A line typed from right to left grows leftwards from its right edge.
      const x = line.rtl && part !== line.text ? line.x + line.width - textWidth(s, face, shownPart) : line.x
      paintLine(s, face, shownPart, x, baselineIn(i * block.lineHeightPx, block.lineHeightPx, size), paint)
    })
    s.restore()
    scratch.tag = tag
  }
  const edge = reach ? reach.x - (right - left) / 2 : size * 0.35 + stroke
  const at = { res, ax: padX + block.width / 2, ay: padY + block.height / 2, ink: [padX + left - edge, padX + right + edge] as const }
  placeDrawing(ctx, sources, `text:${item.id}`, scratch, state, Math.max(0, localMs) / 1000, at, W, H)
}

/** A shape in place of letters, with the outline, shadow, light and gradient letters would have. */
function paintIcon(ctx: CanvasRenderingContext2D, id: IconId, x: number, size: number, paint: Paint) {
  ctx.save()
  ctx.translate(x, 0)
  ctx.lineJoin = 'round'
  traceIcon(ctx, id, size)
  if (paint.glow) {
    ctx.shadowColor = ctx.strokeStyle = paint.glow
    ctx.shadowBlur = size * 0.1 * paint.scale
    ctx.lineWidth = paint.stroke * 2 + size * 0.02
    ctx.stroke()
    ctx.stroke()
    ctx.shadowColor = 'transparent'
  }
  if (paint.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.45)'
    ctx.shadowBlur = size * 0.05 * paint.scale
    ctx.shadowOffsetY = size * 0.02 * paint.scale
  }
  if (paint.stroke > 0) {
    ctx.lineWidth = paint.stroke * 2
    ctx.strokeStyle = paint.strokeColor
    ctx.stroke()
    ctx.shadowColor = 'transparent'
  }
  ctx.fillStyle = paint.color
  if (paint.gradient) {
    const down = ctx.createLinearGradient(0, size * 0.1, 0, size * 0.9)
    down.addColorStop(0, paint.color)
    down.addColorStop(1, paint.gradient)
    ctx.fillStyle = down
  }
  ctx.fill()
  ctx.restore()
}

/**
 * Where each overlay lies: 0 under the ground of large subtitles, 1 over it, 2 over the shade behind words as well.
 * A component made of words and shapes, such as a price tag, stays as bright as it was made over that ground, with all
 * that follows. A shape keeps the colour that was picked for it, unless a layer that covers it lies lower.
 */
function levels(overlays: Overlay[]): number[] {
  const graphic = overlays.findIndex(({ media }) => media.kind === 'group' && !media.clips.length)
  const found: number[] = overlays.map((_, i) => (graphic >= 0 && i >= graphic ? 1 : 0))
  for (let i = overlays.length - 1; i >= 0; i--) {
    const { shape, startMs, durationMs } = overlays[i]
    if (!shape) continue
    found[i] = 2
    for (let k = i + 1; k < overlays.length; k++) {
      if (overlays[k].startMs < startMs + durationMs && overlays[k].startMs + overlays[k].durationMs > startMs) found[i] = Math.min(found[i], found[k])
    }
  }
  return found
}

/** Pictures and shapes with the words over them. `doc` holds only what can be seen behind those words, for their shade. */
interface Storey { doc: VideoDoc; overlays: Overlay[]; words: (TextItem | 'captions')[]; texts: Layered }

const storeys = new WeakMap<Layered, Storey[]>()
/** What the shade of a storey is measured on: every layer below it, and its own as far as they lie under that shade. */
const behind = new WeakMap<VideoDoc, Overlay[]>()

/** The project from the bottom up. As long as the owner moved no layer that is one storey: the project itself. */
function storeysOf(doc: VideoDoc, texts: Layered): Storey[] {
  if (!isLayered(doc)) return [{ doc, overlays: texts.overlays, words: [...texts.under, 'captions', ...texts.credits], texts }]
  const kept = storeys.get(texts)
  if (kept) return kept
  const shapes = new Map(texts.overlays.map((item) => [item.id, item]))
  const placed = new Map([...texts.under, ...texts.credits].map((item) => [item.id, item]))
  const found: Storey[] = []
  let below: Overlay[] = []
  let words: Storey['words'] = []
  let overlays: Overlay[] = []
  const close = () => {
    if (!overlays.length && !words.length) return
    const level = levels(overlays)
    const items = words.filter((word) => word !== 'captions')
    const seen = [...below, ...overlays.filter((_, i) => level[i] < 2)]
    const part: VideoDoc = { ...doc, overlays: seen, texts: items, captions: words.includes('captions') ? doc.captions : { ...doc.captions, on: false } }
    behind.set(part, seen)
    found.push({ doc: part, overlays, words, texts: { overlays, under: items, credits: [] } })
    below = [...below, ...overlays]
    overlays = []
    words = []
  }
  for (const { kind, id } of drawOrder(doc)) {
    if (kind === 'overlay') {
      if (words.length) close()
      overlays.push(shapes.get(id)!)
    } else words.push(kind === 'captions' ? 'captions' : placed.get(id)!)
  }
  close()
  storeys.set(texts, found)
  return found
}

/** One clip and what lies on it, without words: the picture the shade behind them is measured on. */
const paintPicture: PaintPicture = (ctx, doc, span, atMs, sources) => {
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  drawClip(ctx, doc, span, atMs, sources, W, H)
  const known = behind.get(doc)
  const overlays = known ?? layered(ctx, doc, sources).overlays
  const level = known ? [] : levels(overlays)
  // What lies over the shade does not ask for more of it.
  for (const [i, overlay] of overlays.entries()) if (level[i] !== 2 && isVisible(overlay, atMs)) drawOverlay(ctx, overlay, atMs, sources, W, H)
}

/**
 * Measures, ahead of the frames that need it, the picture behind words with a soft shade: every clip whose pictures
 * have arrived, or only the one at `index`. A frame drawn without this measures what it needs itself.
 */
export function prepareShades(ctx: CanvasRenderingContext2D, doc: VideoDoc, given: DrawSources, index?: number): void {
  prepare(ctx, doc, resolveSources(ctx, given), index)
}

function prepare(ctx: CanvasRenderingContext2D, doc: VideoDoc, sources: Sources, index?: number): void {
  const [span] = index === undefined ? [] : clipSpans(doc).filter((one) => one.index === index)
  const overlays = span ? doc.overlays.filter((item) => item.startMs < span.endMs && item.startMs + item.durationMs > span.startMs) : doc.overlays
  // What lies in a component first: its words are part of the picture behind the others.
  for (const media of componentsIn({ clips: span ? [span.clip] : doc.clips, overlays })) prepare(ctx, contentsDoc(media, doc.ratio), innerSources(sources))
  for (const part of isLayered(doc) ? storeysOf(doc, layered(ctx, doc, sources)) : [{ doc }]) measureClips(part.doc, sources, paintPicture, index)
}

export function drawFrame(ctx: CanvasRenderingContext2D, doc: VideoDoc, atMs: number, given: DrawSources): void {
  const W = ctx.canvas.width
  const H = ctx.canvas.height
  const sources = { ...resolveSources(ctx, given), frame: { width: W, height: H, ratio: doc.ratio } }
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'low'
  drawLayers(ctx, doc, atMs, sources, W, H)
  ctx.restore()
}

/** The project, or what lies in a component, from the bottom layer up. */
function drawLayers(ctx: CanvasRenderingContext2D, doc: VideoDoc, atMs: number, sources: Sources, W: number, H: number): void {
  ground(ctx, doc, W, H)

  const active = activeClips(clipSpans(doc), atMs)
  if (active?.previous) {
    const from = sources.scratch('layer:from', W, H)
    const to = sources.scratch('layer:to', W, H)
    drawClip(from.ctx, doc, active.previous, atMs, sources, W, H)
    drawClip(to.ctx, doc, active.current, atMs, sources, W, H)
    drawTransition(ctx, active.current.clip.transition, active.progress, from, to, sources, atMs, W, H)
  } else if (active) {
    drawClip(ctx, doc, active.current, atMs, sources, W, H)
  }

  for (const { doc: part, overlays, words, texts } of storeysOf(doc, layered(ctx, doc, sources))) {
    const level = levels(overlays)
    const layers = (at: number) => { for (const [i, overlay] of overlays.entries()) if (level[i] === at && isVisible(overlay, atMs)) drawOverlay(ctx, overlay, atMs, sources, W, H) }
    layers(0)
    drawSuperGround(ctx, part.captions, atMs, active && { index: doc.clips.indexOf(active.current.clip), sinceMs: atMs - active.current.startMs }, sources, W, H)
    layers(1)
    drawScrim(ctx, part, texts, atMs, sources, W, H, paintPicture)
    layers(2)
    // Credits come last of all, so nothing ever hides who made a picture.
    for (const word of words) {
      if (word === 'captions') drawCaptions(ctx, part.captions, atMs, sources, W, H)
      else if (isVisible(word, atMs)) drawText(ctx, word, atMs, sources, W, H)
    }
  }
}
