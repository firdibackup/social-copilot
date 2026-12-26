'use client'

import { Maximize, Pause, Play, ShieldCheck } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useRef, useState, useSyncExternalStore, type PointerEvent, type RefObject } from 'react'
import { VIDEO_SIZES, type Overlay, type TextItem, type VideoDoc } from '@/lib/video/doc'
import { SAFE } from '@/lib/video/presets'
import { clock, cx, IconButton } from './controls'
import type { Edit } from './use-project'
import { usePlayhead, type Playhead } from './use-player'

const MIDDLE = 0.02
interface Area { x: number; y: number; width: number; height: number }

/** Where an item is, in fractions of the canvas. A text's height is an estimate: only the engine wraps its lines. */
function areaOf(item: Overlay | TextItem, doc: VideoDoc): Area {
  const { x, y, scale } = item.transform
  const canvas = VIDEO_SIZES[doc.ratio]
  if (!('text' in item)) return { x, y, width: item.width * scale, height: item.height * scale }
  const perLine = Math.max(1, item.width / (item.style.size * 0.55))
  const lines = item.text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0)
  return { x, y, width: item.width * scale, height: Math.max(0.05, (lines * item.style.size * item.style.lineHeight + 0.03) * (canvas.width / canvas.height)) * scale }
}
const shown = (item: Overlay | TextItem, ms: number) => ms >= item.startMs && ms < item.startMs + item.durationMs

const noChange = () => () => undefined
export function Preview({ canvas, doc, playhead, state, toggle, selectedId, select, edit, total }: {
  canvas: RefObject<HTMLCanvasElement | null>; doc: VideoDoc; playhead: Playhead; state: string; toggle: () => void
  selectedId: string | null; select: (id: string | null) => void; edit: Edit; total: number
}) {
  const t = useTranslations('video.preview')
  const stage = useRef<HTMLDivElement>(null)
  const [safe, setSafe] = useState(false)
  // An iPhone can only show a video element on the full screen, not this canvas.
  const canFill = useSyncExternalStore(noChange, () => document.fullscreenEnabled, () => false)
  const drag = useRef<{ id: string; x: number; y: number; from: { x: number; y: number }; tag: string } | null>(null)
  const strokes = useRef(0)
  const { width, height } = VIDEO_SIZES[doc.ratio]
  const point = (event: PointerEvent) => {
    const box = event.currentTarget.getBoundingClientRect()
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height }
  }
  const down = (event: PointerEvent) => {
    if (event.button !== 0 || state === 'playing') return
    const at = point(event)
    const inside = (item: Overlay | TextItem) => {
      const area = areaOf(item, doc)
      return shown(item, playhead.get()) && Math.abs(at.x - area.x) <= area.width / 2 && Math.abs(at.y - area.y) <= area.height / 2
    }
    // The selected one wins, then what is drawn on top.
    const items = [...doc.overlays, ...doc.texts].toReversed()
    const hit = items.find((item) => item.id === selectedId && inside(item)) ?? items.find(inside)
    select(hit?.id ?? null)
    if (!hit) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: hit.id, ...at, from: hit.transform, tag: `place:${++strokes.current}` }
  }
  const move = (event: PointerEvent) => {
    const now = drag.current
    if (!now) return
    const at = point(event)
    const settle = (value: number) => Math.abs(value - 0.5) < MIDDLE ? 0.5 : Math.min(1.2, Math.max(-0.2, value))
    const place = { x: settle(now.from.x + at.x - now.x), y: settle(now.from.y + at.y - now.y) }
    const put = <T extends Overlay | TextItem>(item: T): T => item.id === now.id ? { ...item, transform: { ...item.transform, ...place } } : item
    edit((before) => ({ ...before, overlays: before.overlays.map(put), texts: before.texts.map(put) }), now.tag)
  }
  const stop = () => { drag.current = null }
  return (
    <section aria-label={t('label')} className="flex min-h-0 min-w-0 flex-col bg-zinc-100">
      <div ref={stage} className="flex min-h-0 flex-1 items-center justify-center p-3 [container-type:size]">
        <div className="relative touch-none overflow-hidden rounded-lg bg-black shadow-sm" title={selectedId ? t('drag') : undefined} style={{ aspectRatio: `${width} / ${height}`, height: `min(100cqh, 100cqw * ${height / width})` }}
          onPointerDown={down} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop}>
          <canvas ref={canvas} role="img" aria-label={t('label')} className="block size-full" />
          {!total && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white">{t('empty')}</p>}
          {safe && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <div className="absolute inset-x-0 top-0 border-b border-dashed border-white bg-red-500/25" style={{ height: percentOf(SAFE.top) }} />
              <div className="absolute inset-x-0 bottom-0 border-t border-dashed border-white bg-red-500/25" style={{ height: percentOf(SAFE.bottom) }} />
              <div className="absolute border-x border-dashed border-white" style={{ top: percentOf(SAFE.top), bottom: percentOf(SAFE.bottom), left: percentOf(SAFE.side), right: percentOf(SAFE.side) }} />
            </div>
          )}
          {state !== 'playing' && <Outline item={[...doc.overlays, ...doc.texts].find((item) => item.id === selectedId)} doc={doc} playhead={playhead} />}
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-center gap-1 pb-2">
        <IconButton icon={ShieldCheck} label={t('safe')} active={safe} onClick={() => setSafe(!safe)} />
        <IconButton icon={state === 'paused' ? Play : Pause} label={t(state === 'paused' ? 'play' : 'pause')} keys="Space" disabled={!total} onClick={toggle} className="bg-ink text-white hover:bg-zinc-700" />
        {canFill && <IconButton icon={Maximize} label={t('fullscreen')} onClick={() => void stage.current?.requestFullscreen()} />}
        <Time playhead={playhead} total={total} />
      </div>
    </section>
  )
}

const percentOf = (share: number) => `${share * 100}%`

function Outline({ item, doc, playhead }: { item: Overlay | TextItem | undefined; doc: VideoDoc; playhead: Playhead }) {
  const ms = usePlayhead(playhead)
  if (!item || !shown(item, ms)) return null
  const area = areaOf(item, doc)
  return <div aria-hidden="true" className={cx('pointer-events-none absolute border-2 border-accent')} style={{ left: percentOf(area.x), top: percentOf(area.y), width: percentOf(area.width), height: percentOf(area.height), transform: `translate(-50%, -50%) rotate(${item.transform.rotation}deg)` }} />
}

function Time({ playhead, total }: { playhead: Playhead; total: number }) {
  return <span className="w-24 text-center text-xs text-ink-muted tabular-nums lg:hidden">{clock(usePlayhead(playhead), true)} / {clock(total)}</span>
}
