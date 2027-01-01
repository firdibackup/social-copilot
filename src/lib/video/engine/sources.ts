/**
 * What `drawFrame` needs from where it runs: the editor's `FrameSources` (render.ts) gives the pictures and video
 * frames. Scratch canvases and font families have defaults that work in a browser and on the server.
 */
import type { VideoRatio } from '../doc'
import { cssFamily } from '../../google-fonts'
import type { FrameSources } from '../render'
import type { Shader } from './fx/shader'
import { shadeInBrowser } from './fx/webgl'

export interface Picture {
  image: CanvasImageSource
  width: number
  height: number
}

export interface Scratch {
  canvas: CanvasImageSource
  ctx: CanvasRenderingContext2D
  width: number
  height: number
  /** What the canvas holds; the engine redraws when it differs. '' on a new canvas. */
  tag: string
}

export interface DrawSources extends FrameSources {
  /** A canvas kept under `key` between frames. */
  scratch?: (key: string, width: number, height: number) => Scratch
  /** Called before a frame is drawn: the canvases asked for after it are in use until the next call. */
  begin?: () => void
  /** The CSS font-family of a catalogue font; by default the name the Google stylesheet uses. */
  fontFamily?: (name: string) => string
  /** Changes when a font or picture arrives, so cached text and pictures are drawn again. */
  epoch?: number
  /**
   * A video's frame at a time `stillNeeds` names, for the shade of a soft box to be measured on; `null` while it has
   * not been read. Without it the shade over a video keeps the strength its box says.
   */
  still?: FrameSources['picture']
  /** Draws `input` through an effect's shader onto `target`; false when it can't. By default the browser's WebGL. */
  shade?: (input: Scratch, shader: Shader, target: Scratch) => boolean
}

/** `DrawSources` with every default filled in. */
export interface Sources {
  picture(assetId: string, sourceMs: number | null): Picture | null
  still(assetId: string, sourceMs: number): Picture | null
  scratch(key: string, width: number, height: number): Scratch
  /** `input` drawn through an effect's shader, kept under `key`; `null` where that can't be done. */
  shade(key: string, input: Scratch, shader: Shader): CanvasImageSource | null
  fontFamily(name: string): string
  epoch: number
  /** The whole picture being drawn, which is what a component is drawn at. */
  frame: { width: number; height: number; ratio: VideoRatio }
}

type CreateCanvas = (width: number, height: number) => { canvas: CanvasImageSource; ctx: CanvasRenderingContext2D }

/**
 * Scratch canvases with a bound on their memory: the least recently used go first, but none that the frame being drawn
 * has asked for.
 */
export function scratchPool(create: CreateCanvas, maxPixels = 24_000_000) {
  const held = new Map<string, Scratch>()
  const inUse = new Set<string>()
  let framed = false
  let pixels = 0
  const drop = (key: string) => {
    const entry = held.get(key)
    if (!entry) return
    pixels -= entry.width * entry.height
    held.delete(key)
    // Frees a browser canvas's backing store at once.
    const canvas = entry.canvas as { width: number; height: number }
    canvas.width = 0
    canvas.height = 0
  }
  return {
    begin() { framed = true; inUse.clear() },
    get(key: string, width: number, height: number): Scratch {
      const w = Math.max(1, Math.round(width))
      const h = Math.max(1, Math.round(height))
      if (framed) inUse.add(key)
      const found = held.get(key)
      if (found && found.width === w && found.height === h) {
        held.delete(key)
        held.set(key, found)
        return found
      }
      drop(key)
      for (const oldest of held.keys()) {
        if (pixels + w * h <= maxPixels) break
        if (!inUse.has(oldest)) drop(oldest)
      }
      const scratch: Scratch = { ...create(w, h), width: w, height: h, tag: '' }
      held.set(key, scratch)
      pixels += w * h
      return scratch
    },
    clear() { for (const key of [...held.keys()]) drop(key) },
    get pixels() { return pixels },
  }
}

type AnyCanvas = { getContext(kind: '2d'): unknown }

/** A canvas like the one being drawn on: `OffscreenCanvas` or a DOM canvas in a browser, `new Canvas` on the server. */
function canvasLike(target: CanvasRenderingContext2D, width: number, height: number) {
  const Ctor = (target.canvas as { constructor?: unknown }).constructor as (new (w: number, h: number) => AnyCanvas) | undefined
  let canvas: AnyCanvas
  if (typeof document !== 'undefined') canvas = Object.assign(document.createElement('canvas'), { width, height })
  else if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(width, height)
  else if (Ctor) canvas = new Ctor(width, height)
  else throw new Error('no canvas to draw on')
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D
  ctx.imageSmoothingQuality = 'low'
  return { canvas: canvas as unknown as CanvasImageSource, ctx }
}

const pools = new WeakMap<DrawSources, ReturnType<typeof scratchPool>>()

export function resolveSources(ctx: CanvasRenderingContext2D, given: DrawSources): Sources {
  let { scratch, begin } = given
  if (!scratch) {
    let pool = pools.get(given)
    if (!pool) {
      pool = scratchPool((width, height) => canvasLike(ctx, width, height))
      pools.set(given, pool)
    }
    ({ get: scratch, begin } = pool)
  }
  begin?.()
  const usable = (found: ReturnType<FrameSources['picture']>): Picture | null =>
    found && found.width > 0 && found.height > 0 ? { image: found.source as CanvasImageSource, width: found.width, height: found.height } : null
  const canvases = scratch
  return {
    shade(key, input, shader) {
      const target = canvases(`shaded:${key}`, Math.ceil(input.width * shader.scale), Math.ceil(input.height * shader.scale))
      return (given.shade ?? shadeInBrowser)(input, shader, target) ? target.canvas : null
    },
    picture: (assetId, sourceMs) => usable(given.picture(assetId, sourceMs)),
    still: (assetId, sourceMs) => usable(given.still?.(assetId, sourceMs) ?? null),
    scratch,
    fontFamily: given.fontFamily ?? cssFamily,
    epoch: given.epoch ?? 0,
    frame: { width: ctx.canvas.width, height: ctx.canvas.height, ratio: '9:16' },
  }
}

const inner = new WeakMap<Sources['scratch'], Sources['scratch']>()

/** The sources for what lies in a component: its canvases have names of their own, so they never meet those around it. */
export function innerSources(sources: Sources): Sources {
  const { scratch } = sources
  let own = inner.get(scratch)
  // Always the same function: what is measured of a picture is kept by it.
  if (!own) inner.set(scratch, (own = (key, width, height) => scratch(`in>${key}`, width, height)))
  return { ...sources, scratch: own, shade: (key, input, shader) => sources.shade(`in>${key}`, input, shader) }
}
