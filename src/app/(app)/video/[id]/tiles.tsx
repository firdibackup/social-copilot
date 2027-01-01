'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes } from 'react'
import { newClip } from '@/lib/video/defaults'
import type { VideoDoc } from '@/lib/video/doc'
import { loadDocFontsInBrowser } from '@/lib/video/engine/browser/fonts'
import type { DrawSources } from '@/lib/video/engine/sources'
import { clipSpans } from '@/lib/video/engine/time'
import { everyTracks, pictureOf } from '@/lib/video/nested'
import type { VideoMedia } from '@/lib/video/options'
import { cx, FOCUS } from './controls'
import { useEditor } from './editor-context'

/** The small pictures of the side panels, drawn by the engine that draws the video, so a tile never lies. */

type Draw = (ctx: CanvasRenderingContext2D, ms: number) => void

/** A button with a canvas on it: `rest` is the moment it shows, and it plays `loop` ms round while pointed at. */
export function TileButton({ size: [width, height], draw, rest = 0, loop = 0, canvasClass, label, className, ...button }: {
  size: readonly [number, number]; draw: Draw; rest?: number; loop?: number; canvasClass?: string; label: string
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef(draw)
  const [live, setLive] = useState(false)
  useEffect(() => {
    latest.current = draw
    const ctx = canvas.current?.getContext('2d')
    if (ctx && !live) draw(ctx, rest)
  })
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !live || !loop || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const start = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      latest.current(ctx, Math.max(0, now - start) % loop)
      frame = requestAnimationFrame(tick)
    })
    return () => {
      cancelAnimationFrame(frame)
      latest.current(ctx, rest)
    }
  }, [live, loop, rest])
  return (
    <button type="button" {...button} onPointerEnter={() => setLive(true)} onPointerLeave={() => setLive(false)} onFocus={() => setLive(true)} onBlur={() => setLive(false)}
      className={cx('block min-w-0 overflow-hidden rounded-lg border border-hairline text-left hover:border-zinc-400 aria-pressed:border-accent aria-pressed:ring-1 aria-pressed:ring-accent', FOCUS, className)}>
      <canvas ref={canvas} width={width} height={height} aria-hidden="true" className={cx('block w-full', canvasClass)} />
      <span className="line-clamp-2 px-1 py-1 text-center text-[11px] leading-tight font-medium break-words text-ink">{label}</span>
    </button>
  )
}

/** Shaders already built on this page, by what they draw. */
const built = new Set<string>()
let turns: Promise<unknown> = Promise.resolve()
/** True once it is this tile's turn to build its shader: one at a time, so the page keeps answering. */
export function useTurn(shader: string): boolean {
  const [ready, setReady] = useState(() => built.has(shader))
  useEffect(() => {
    if (ready) return
    let live = true
    turns = turns.then(() => new Promise((next) => {
      if (!live) return next(null)
      built.add(shader)
      setReady(true)
      setTimeout(next, 30)
    }))
    return () => { live = false }
  }, [ready, shader])
  return ready
}

/** The fonts these documents draw with; the number rises when they arrive, to draw again. */
export function useDocFonts(docs: readonly VideoDoc[]): number {
  const [version, setVersion] = useState(0)
  const latest = useRef(docs)
  useEffect(() => { latest.current = docs })
  const key = JSON.stringify(docs.map((doc) => [everyTracks(doc).flatMap(({ texts }) => texts).map((item) => [item.style.font, item.style.weight]), doc.captions.style.font, doc.captions.style.weight]))
  useEffect(() => {
    let live = true
    void Promise.allSettled(latest.current.map(loadDocFontsInBrowser)).then(() => { if (live) setVersion((n) => n + 1) })
    return () => { live = false }
  }, [key])
  return version
}

/** The pictures of these files, a video by its cover; `sources` is what the engine reads them through. */
export function useTileSources(files: Record<string, VideoMedia>, assetIds: readonly string[], fonts = 0): DrawSources {
  const [loaded, setLoaded] = useState<ReadonlyMap<string, HTMLImageElement>>(new Map())
  const key = JSON.stringify(assetIds.flatMap((id) => {
    const file = files[id]
    const url = file?.kind === 'image' ? file.url : file?.posterUrl
    return url ? [[id, url]] : []
  }))
  useEffect(() => {
    let live = true
    for (const [id, url] of JSON.parse(key) as [string, string][]) {
      const image = new Image()
      // The shade behind words is measured on it, which a picture from elsewhere only allows when asked for like this.
      image.crossOrigin = 'anonymous'
      image.onload = () => { if (live) setLoaded((before) => before.has(id) ? before : new Map(before).set(id, image)) }
      image.src = url
    }
    return () => { live = false }
  }, [key])
  return useMemo(() => {
    const picture = (assetId: string) => {
      const image = loaded.get(assetId)
      return image ? { source: image, width: image.naturalWidth, height: image.naturalHeight } : null
    }
    return { epoch: fonts + loaded.size, picture, still: picture }
  }, [loaded, fonts])
}

/** What the text and subtitle tiles draw their words on: the picture at the playhead, a dark plain when there is none. */
export function useTileBackdrop(fonts: number, durationMs: number): { sources: DrawSources; clips: VideoDoc['clips'] } {
  const { doc, files } = useEditor()
  const under = useClipAtPlayhead()
  const clip = doc.clips.find((one) => one.id === under)
  const media = clip && pictureOf(clip.media)
  const sources = useTileSources(files, media ? [media.assetId] : [], fonts)
  const clips = useMemo(() => clip && media ? [newClip(media, durationMs, { look: clip.look })] : [], [clip, media, durationMs])
  return { sources, clips }
}

/** The clip under the playhead. The panel is drawn again only when that changes, not on every frame. */
export function useClipAtPlayhead(): string | null {
  const { doc, playhead } = useEditor()
  const at = () => {
    const ms = playhead.get()
    const spans = clipSpans(doc)
    return (spans.findLast((span) => ms >= span.startMs) ?? spans[0])?.clip.id ?? null
  }
  return useSyncExternalStore(playhead.subscribe, at, () => null)
}
