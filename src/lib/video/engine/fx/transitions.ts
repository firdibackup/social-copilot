/** The transitions taken over from CanCut 0.5.2 (MIT, see LICENSE-CANCUT.txt), drawn from the two whole frames. */
import type { FxUse } from '../../doc'
import type { Scratch, Sources } from '../sources'
import type { FxKind, MoreTransition } from './catalogue'
import { shaderOf } from './shader'

/** Its number in the shader; `linear` ones go at a steady pace, the others start and stop softly. */
const SHAPES: Partial<Record<MoreTransition, number>> = {
  wipeRight: 4, wipeDown: 5, split: 6, clock: 7, blinds: 8, diagonal: 9, star: 10, heart: 11, diamond: 12, hexagons: 13, vBlinds: 14, checker: 15,
  mosaic: 16, ink: 17, waveEdge: 18, cross: 19, splitV: 20, diagonalBack: 21, fan: 22, stripes: 23, dots: 24, spiral: 25, zigzag: 26, burn: 27,
  triangle: 28, slices: 29, brush: 30, clouds: 31, iris: 32, box: 33, scatter: 34, bars: 35, barsUp: 36, curtain: 37, ring: 38,
}
const LINEAR: readonly MoreTransition[] = ['clock', 'checker', 'slices', 'hexagons', 'dots', 'brush', 'spiral', 'box', 'scatter', 'ink', 'clouds']

/** An effect that is strongest in the middle, where one picture takes the place of the other. */
const PEAKS: Partial<Record<MoreTransition, [kind: FxKind, speed: number, much?: number]>> = {
  pixelate: ['mosaic', 0], shake: ['shake', 1], spinBlur: ['spinBlur', 0], motionBlur: ['motionBlur', 0], strobe: ['strobe', 2], neon: ['neon', 1],
  invert: ['invert', 0, 1.5], rgbSplit: ['rgbSplit', 0], static: ['static', 1], blocks: ['brokenBlocks', 2], vhs: ['vhs', 2], hologram: ['hologram', 1],
  swirl: ['swirl', 0], shatter: ['shatter', 0], fisheye: ['fisheye', 0], glass: ['glass', 0], glassBlocks: ['glassBlocks', 0], fog: ['fog', 1],
  film: ['oldFilm', 1, 1.4],
}
/** Light and weather that lie over two pictures dissolving into each other. */
const OVER: Partial<Record<MoreTransition, [kind: FxKind, speed: number]>> = {
  lightLeak: ['lightLeak', 2], flare: ['flare', 2], rays: ['rays', 2], ripple: ['ripple', 1.5], heat: ['heat', 1.5], wave: ['wave', 1.5],
  confetti: ['confetti', 1.4], hearts: ['hearts', 1.4], petals: ['petals', 1.4], bubbles: ['bubbles', 1.4], snowfall: ['snow', 1.4], sparkles: ['sparkle', 1.4],
}
const LIGHTS: readonly MoreTransition[] = ['lightLeak', 'flare', 'rays']
const MOVES: readonly MoreTransition[] = ['ripple', 'heat', 'wave']

/** Where a picture is: `x` and `y` in frames from its place, `rotation` in degrees. */
interface Layer { x: number; y: number; scale: number; rotation: number; wide: number; tall: number; opacity: number; exposure: number; fx: FxUse[]; wipe?: { shape: number; k: number } }

const smooth = (k: number) => k * k * (3 - 2 * k)

function bounce(k: number) {
  const fall = (at: number, floor: number) => 7.5625 * (k - at) * (k - at) + floor
  if (k < 1 / 2.75) return fall(0, 0)
  if (k < 2 / 2.75) return fall(1.5 / 2.75, 0.75)
  return k < 2.5 / 2.75 ? fall(2.25 / 2.75, 0.9375) : fall(2.625 / 2.75, 0.984375)
}

/** One of the two pictures at `k` (0–1) of the transition. */
export function layerAt(kind: MoreTransition, k: number, incoming: boolean): Layer {
  const l: Layer = { x: 0, y: 0, scale: 1, rotation: 0, wide: 1, tall: 1, opacity: 1, exposure: 0, fx: [] }
  const e = smooth(k)
  const far = 1 - e
  const peak = 1 - Math.abs(2 * k - 1)
  const add = (fx: FxKind, amount: number, speed = 0) => { l.fx.push({ kind: fx, amount, speed }) }
  /** Out of sight until the middle, or from it. */
  const swap = () => { if ((k >= 0.5) !== incoming) l.opacity = 0 }

  const shape = SHAPES[kind]
  if (shape) {
    if (incoming) l.wipe = { shape, k: LINEAR.includes(kind) ? k : e }
    return l
  }
  const peaking = PEAKS[kind]
  if (peaking) {
    swap()
    add(peaking[0], Math.min(1, peak * (peaking[2] ?? 1)), peaking[1])
    return l
  }
  const over = OVER[kind]
  if (over) {
    if (incoming) l.opacity = e
    if (LIGHTS.includes(kind)) {
      add(over[0], smooth(peak), over[1])
      l.exposure = 0.5 * peak
    } else if (MOVES.includes(kind)) add(over[0], peak, over[1])
    // What falls is drawn once, on the picture on top.
    else if (incoming || k < 0.02) add(over[0], Math.min(1, peak * 1.6), over[1])
    return l
  }
  switch (kind) {
    case 'mirror':
    case 'kaleido':
      swap()
      add(kind, 0.5, -Math.max(peak, 1e-4))
      break
    case 'zoomBlur':
      swap()
      l.scale = 1 + 0.5 * (incoming ? far : e)
      add('zoomBlur', peak)
      break
    case 'whip':
    case 'whipRight': {
      const way = kind === 'whip' ? 1 : -1
      l.x = way * (incoming ? far : -e)
      add('motionBlur', peak)
      break
    }
    case 'whipUp':
    case 'whipDown': {
      const way = kind === 'whipUp' ? 1 : -1
      l.y = way * (incoming ? far : -e)
      add('vBlur', peak)
      break
    }
    case 'pushRight': l.x = incoming ? -far : e; break
    case 'pushDown': l.y = incoming ? -far : e; break
    case 'zoomOut':
      l.scale = incoming ? 1 + 0.8 * far : 1 - 0.35 * e
      if (incoming) l.opacity = e
      break
    case 'zoomSpin':
      if (!incoming) break
      l.scale = 0.05 + 0.95 * e
      l.rotation = -200 * far
      l.opacity = Math.min(1, k * 3)
      break
    case 'spinBack':
      swap()
      l.rotation = incoming ? 90 * far : -90 * e
      l.scale = 1 + 0.8 * peak
      add('spinBlur', peak * 0.6)
      break
    case 'panZoom':
      swap()
      l.scale = incoming ? 0.55 + 0.45 * e : 1 + 1.2 * e
      add('zoomBlur', peak * 0.7)
      break
    case 'panTilt':
      swap()
      l.y = incoming ? 0.5 * far : -0.5 * e
      l.scale = 1 + 0.9 * peak
      add('vBlur', peak * 0.6)
      break
    case 'roll':
      swap()
      l.rotation = incoming ? -180 * far : 180 * e
      l.scale = 1 + 0.9 * peak
      add('spinBlur', peak * 0.5)
      break
    case 'swing': {
      if (!incoming) break
      // Fast at first, slower as it arrives.
      const away = (1 - k) ** 3
      l.rotation = 70 * away
      l.x = 1.1 * away
      l.y = -0.6 * away
      break
    }
    case 'drop': if (incoming) l.y = bounce(k) - 1; break
    case 'flipH':
    case 'flipV': {
      swap()
      const share = Math.max(0.002, Math.abs(Math.cos(Math.PI * e)))
      if (kind === 'flipH') l.wide = share
      else l.tall = share
      l.scale = 1 - 0.12 * peak
      break
    }
    case 'cube':
    case 'cubeUp': {
      const share = incoming ? e : far
      const shift = incoming ? far / 2 : -e / 2
      if (kind === 'cube') [l.wide, l.x] = [Math.max(0.002, share), shift]
      else [l.tall, l.y] = [Math.max(0.002, share), shift]
      l.exposure = -0.5 * (1 - share)
      break
    }
    case 'stretch':
    case 'stretchUp': {
      swap()
      const share = 1 + 5 * peak * peak
      if (kind === 'stretch') l.wide = share
      else l.tall = share
      add(kind === 'stretch' ? 'motionBlur' : 'vBlur', peak * 0.5)
      break
    }
    case 'bloom':
      swap()
      l.exposure = 1.6 * peak
      add('glow', peak)
      break
  }
  return l
}

/** Draws the moment `progress` (0–1) over the ground already on `ctx`; false where there is no shader to draw it with. */
export function drawMoreTransition(ctx: CanvasRenderingContext2D, kind: MoreTransition, progress: number, from: Scratch, to: Scratch, sources: Sources, seconds: number, W: number, H: number): boolean {
  const drawn = ([[from, false], [to, true]] as const).flatMap(([frame, incoming]) => {
    const layer = layerAt(kind, progress, incoming)
    if (layer.opacity <= 0.0005 || layer.scale <= 0) return []
    let image = frame.canvas
    if (layer.wipe || layer.exposure || layer.fx.some((fx) => fx.amount > 0)) {
      const shader = shaderOf(layer.exposure ? { adjust: { exposure: layer.exposure } } : {}, frame.width, frame.height, H, seconds, layer.fx, layer.wipe)
      const shaded = sources.shade(incoming ? 'transition:to' : 'transition:from', frame, shader)
      if (!shaded) return [null]
      image = shaded
    }
    return [{ image, layer }]
  })
  if (drawn.includes(null)) return false
  for (const one of drawn) {
    if (!one) continue
    const { image, layer } = one
    ctx.save()
    ctx.globalAlpha = layer.opacity
    ctx.translate((0.5 + layer.x) * W, (0.5 + layer.y) * H)
    ctx.rotate((layer.rotation * Math.PI) / 180)
    ctx.scale(layer.scale * layer.wide, layer.scale * layer.tall)
    ctx.drawImage(image, -W / 2, -H / 2, W, H)
    ctx.restore()
  }
  return true
}
