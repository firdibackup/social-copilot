'use client'

import { ArrowLeft, ArrowRight, Captions, Copy, Film, Layers, Music, Scissors, Trash2, Type, ZoomIn, ZoomOut } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { plainUrl } from '@/lib/video/client'
import { captionLines } from '@/lib/video/compose'
import type { AudioItem, Media, VideoDoc } from '@/lib/video/doc'
import { moveItem, reorderClip, snap, snapMove, snapPoints, trim } from '@/lib/video/engine'
import type { VideoMedia } from '@/lib/video/options'
import { clipSpans, docDurationMs } from '@/lib/video/timeline'
import { clock, cx, FOCUS, IconButton, type IconType } from './controls'
import type { Edit } from './use-project'
import { usePlayhead, type Playhead } from './use-player'

/** Width of the row names, in px; the ruler's zero sits right behind it. */
const NAMES = 40
const SNAP_PX = 8
const TOUCH_SLOP = 4
const ZOOMS = [12, 20, 32, 48, 72, 110, 160]

interface Lane<T> { item: T; lane: number }
/** Items that overlap in time go below each other. */
function lanes<T extends { startMs: number; durationMs: number }>(items: readonly T[]): { placed: Lane<T>[]; count: number } {
  const ends: number[] = []
  const placed = items.toSorted((a, b) => a.startMs - b.startMs).map((item) => {
    const free = ends.findIndex((end) => end <= item.startMs)
    const lane = free < 0 ? ends.length : free
    ends[lane] = item.startMs + item.durationMs
    return { item, lane }
  })
  return { placed, count: Math.max(1, ends.length) }
}

export interface TimelineProps {
  doc: VideoDoc
  files: Readonly<Record<string, VideoMedia>>
  playhead: Playhead
  playing: boolean
  selectedId: string | null
  select: (id: string | null) => void
  seek: (ms: number) => void
  edit: Edit
  actions: { split: () => void; copy: () => void; remove: () => void; move: (by: -1 | 1) => void }
  openCaptions: () => void
}

export function TimelineView({ doc, files, playhead, playing, selectedId, select, seek, edit, actions, openCaptions }: TimelineProps) {
  const t = useTranslations('video.timeline')
  const [zoom, setZoom] = useState(3)
  const scroller = useRef<HTMLDivElement>(null)
  const strokes = useRef(0)
  const px = ZOOMS[zoom] / 1000
  const total = docDurationMs(doc)
  const width = Math.max(600, (total + 6000) * px)
  const isClip = doc.clips.some((clip) => clip.id === selectedId)

  // While it plays, the view follows the playhead a page at a time.
  useEffect(() => playhead.subscribe(() => {
    const view = scroller.current
    if (!view || !playing) return
    const x = NAMES + playhead.get() * px
    if (x < view.scrollLeft + NAMES || x > view.scrollLeft + view.clientWidth - 24) view.scrollLeft = x - NAMES - 24
  }), [playhead, playing, px])

  /** Follows the pointer until it is let go. Listeners sit on the window: a clip that changes place would lose a capture. */
  const follow = (event: ReactPointerEvent, move: (deltaMs: number, tag: string) => void) => {
    if (event.button !== 0) return
    const { clientX, pointerId } = event
    const tag = `drag:${++strokes.current}`
    let started = false
    const onMove = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return
      started ||= Math.abs(next.clientX - clientX) > TOUCH_SLOP
      if (started) move((next.clientX - clientX) / px, tag)
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }
  const near = SNAP_PX / px
  const startMove = (event: ReactPointerEvent, id: string) => {
    select(id)
    // A finger scrolls the timeline; it moves an item only once that item is selected.
    if (event.pointerType === 'touch' && id !== selectedId) return
    const from = doc
    const span = clipSpans(from).find(({ clip }) => clip.id === id)
    if (span) {
      follow(event, (delta, tag) => {
        const middle = span.startMs + span.clip.durationMs / 2 + delta
        const index = clipSpans(from).filter((other) => other.index !== span.index && (other.startMs + other.endMs) / 2 < middle).length
        edit(() => reorderClip(from, id, index), tag)
      })
      return
    }
    const item = [...from.overlays, ...from.texts, ...from.audio].find((one) => one.id === id)
    if (!item) return
    const points = snapPoints(from, id, playhead.get())
    follow(event, (delta, tag) => edit(() => moveItem(from, id, snapMove(item.startMs + delta, item.durationMs, points, near).startMs), tag))
  }
  const startTrim = (event: ReactPointerEvent, id: string, edge: 'start' | 'end') => {
    event.stopPropagation()
    const from = doc
    const span = clipSpans(from).find(({ clip }) => clip.id === id)
    const item = [...from.overlays, ...from.texts, ...from.audio].find((one) => one.id === id)
    const [startMs, endMs] = span ? [span.startMs, span.endMs] : item ? [item.startMs, item.startMs + item.durationMs] : [0, 0]
    const points = snapPoints(from, id, playhead.get())
    const at = edge === 'start' ? startMs : endMs
    follow(event, (delta, tag) => edit(() => trim(from, id, edge, snap(at + delta, points, near).ms - at, sourceLength(from, id, files)), tag))
  }

  const shared = { px, selectedId, select, move: startMove, trim: startTrim }
  const overlays = lanes(doc.overlays)
  const texts = lanes(doc.texts)
  const audio = lanes(doc.audio)
  const pictureOf = (media: Media): CSSProperties => {
    if (media.kind === 'color') return { backgroundColor: media.color }
    const file = files[media.assetId]
    const url = file?.posterUrl ?? (file?.kind === 'image' ? file.url : null)
    return url ? { backgroundImage: `url("${plainUrl(url)}")`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' } : {}
  }
  const seekAt = (event: PointerEvent | ReactPointerEvent, ruler: Element) => seek(Math.max(0, Math.min(total, (event.clientX - ruler.getBoundingClientRect().left) / px)))

  return (
    <section aria-label={t('label')} className="flex min-h-0 flex-col border-t border-hairline bg-white select-none">
      <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-hairline px-2 py-1">
        <IconButton icon={Scissors} label={t('split')} keys="S" disabled={!total} onClick={actions.split} />
        <IconButton icon={Copy} label={t('copy')} keys="Ctrl+D" disabled={!selectedId} onClick={actions.copy} />
        <IconButton icon={Trash2} label={t('remove')} keys="Delete" disabled={!selectedId} onClick={actions.remove} />
        <IconButton icon={ArrowLeft} label={t('earlier')} disabled={!isClip} onClick={() => actions.move(-1)} />
        <IconButton icon={ArrowRight} label={t('later')} disabled={!isClip} onClick={() => actions.move(1)} />
        <Clock playhead={playhead} total={total} />
        <IconButton icon={ZoomOut} label={t('zoomOut')} disabled={zoom === 0} onClick={() => setZoom(zoom - 1)} />
        <IconButton icon={ZoomIn} label={t('zoomIn')} disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)} />
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-auto overscroll-contain" onPointerDown={(event) => { if (event.target === event.currentTarget) select(null) }}>
        <div className="relative" style={{ width: width + NAMES }}>
          <Ruler px={px} total={total} width={width} playhead={playhead} label={t('ruler')} seek={seek}
            onPointerDown={(event) => {
              const ruler = event.currentTarget
              ruler.setPointerCapture(event.pointerId)
              seekAt(event, ruler)
            }}
            onPointerMove={(event) => { if (event.currentTarget.hasPointerCapture(event.pointerId)) seekAt(event, event.currentTarget) }} />
          <Row icon={Film} name={t('clips')} height={52}>
            {clipSpans(doc).map(({ clip, index, startMs, endMs }) => (
              <Item key={clip.id} {...shared} id={clip.id} name={t('clip', { number: index + 1, seconds: (clip.durationMs / 1000).toFixed(1) })} startMs={startMs} durationMs={endMs - startMs} lane={0} height={50}
                look="items-end border border-white bg-zinc-300 text-white" style={pictureOf(clip.media)}><span className="rounded bg-black/65 px-1 tabular-nums">{index + 1}</span></Item>
            ))}
          </Row>
          <Row icon={Layers} name={t('overlays')} height={overlays.count * 28}>
            {overlays.placed.map(({ item: one, lane }) => (
              <Item key={one.id} {...shared} id={one.id} name={t(one.media.kind === 'image' ? 'photo' : one.media.kind === 'video' ? 'video' : 'color')} startMs={one.startMs} durationMs={one.durationMs} lane={lane} height={26}
                look="bg-sky-200 text-sky-950" style={pictureOf(one.media)} />
            ))}
          </Row>
          <Row icon={Type} name={t('texts')} height={texts.count * 28}>
            {texts.placed.map(({ item: one, lane }) => (
              <Item key={one.id} {...shared} id={one.id} name={one.text} startMs={one.startMs} durationMs={one.durationMs} lane={lane} height={26} look="bg-amber-100 text-amber-950"><span className="truncate">{one.text}</span></Item>
            ))}
          </Row>
          <Row icon={Captions} name={t('captions')} height={28}>
            {doc.captions.on && captionLines(doc).map((page) => (
              <button key={`${page.startMs}-${page.words[0].text}`} type="button" onClick={() => { seek(page.startMs); openCaptions() }}
                className={cx('absolute top-0 h-[26px] truncate rounded-md border border-white bg-emerald-100 px-1 text-left text-xs text-emerald-950', FOCUS)}
                style={{ left: page.startMs * px, width: Math.max(4, (page.endMs - page.startMs) * px) }}>{page.words.map((word) => word.text).join(' ')}</button>
            ))}
          </Row>
          <Row icon={Music} name={t('audio')} height={audio.count * 34}>
            {audio.placed.map(({ item: one, lane }) => (
              <Item key={one.id} {...shared} id={one.id} name={one.voice?.text || t(one.role)} startMs={one.startMs} durationMs={one.durationMs} lane={lane} height={32}
                look={one.role === 'voice' ? 'relative bg-violet-100 text-violet-950' : 'relative bg-teal-100 text-teal-950'}><Wave item={one} file={files[one.assetId]} /><span className="relative truncate">{one.voice?.text || t(one.role)}</span></Item>
            ))}
          </Row>
          <Needle playhead={playhead} px={px} />
        </div>
      </div>
    </section>
  )
}

function Item({ id, name, startMs, durationMs, lane, height, look, style, children, px, selectedId, select, move, trim }: {
  id: string; name: string; startMs: number; durationMs: number; lane: number; height: number; look: string; style?: CSSProperties; children?: ReactNode
  px: number; selectedId: string | null; select: (id: string) => void
  move: (event: ReactPointerEvent, id: string) => void; trim: (event: ReactPointerEvent, id: string, edge: 'start' | 'end') => void
}) {
  const t = useTranslations('video.timeline')
  const selected = id === selectedId
  return (
    <div className={cx('absolute rounded-md', selected && 'z-10 ring-2 ring-accent')} style={{ left: startMs * px, width: Math.max(6, durationMs * px), top: lane * (height + 2), height, touchAction: selected ? 'none' : 'pan-x' }}>
      {/* The mark lets Space play the video while an item has the focus. */}
      <button type="button" data-item="" aria-label={t('item', { name, start: clock(startMs, true), seconds: (durationMs / 1000).toFixed(1) })} aria-pressed={selected}
        onPointerDown={(event) => move(event, id)} onClick={() => select(id)}
        className={cx('flex size-full items-center overflow-hidden rounded-md px-1.5 text-left text-xs', look, FOCUS)} style={{ touchAction: 'inherit', ...style }}>{children}</button>
      {selected && (['start', 'end'] as const).map((edge) => (
        <span key={edge} aria-hidden="true" onPointerDown={(event) => trim(event, id, edge)}
          className={cx('absolute inset-y-0 flex w-3 cursor-ew-resize touch-none items-center justify-center bg-accent', edge === 'start' ? '-left-1.5 rounded-l-md' : '-right-1.5 rounded-r-md')}><span className="h-3 w-0.5 rounded bg-white" /></span>
      ))}
    </div>
  )
}

/** How long the file behind an item is, so its end can't be dragged past it. */
export function sourceLength(doc: VideoDoc, id: string, files: Readonly<Record<string, VideoMedia>>): number | undefined {
  const media = [...doc.clips, ...doc.overlays].find((one) => one.id === id)?.media
  const assetId = media ? (media.kind === 'video' ? media.assetId : null) : doc.audio.find((one) => one.id === id)?.assetId
  return assetId ? files[assetId]?.durationMs || undefined : undefined
}

function Row({ icon: Icon, name, height, children }: { icon: IconType; name: string; height: number; children: ReactNode }) {
  return (
    <div role="group" aria-label={name} className="flex border-b border-zinc-100 py-1">
      <div title={name} style={{ width: NAMES }} className="sticky left-0 z-20 flex shrink-0 items-center justify-center bg-white text-ink-muted"><Icon size={16} aria-hidden="true" /></div>
      <div className="relative flex-1" style={{ height }}>{children}</div>
    </div>
  )
}

function Ruler({ px, total, width, playhead, label, seek, ...pointer }: {
  px: number; total: number; width: number; playhead: Playhead; label: string; seek: (ms: number) => void
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void; onPointerMove: (event: ReactPointerEvent<HTMLDivElement>) => void
}) {
  const ms = usePlayhead(playhead)
  const every = [1, 2, 5, 10, 30].find((seconds) => seconds * 1000 * px >= 44) ?? 60
  const keys = (event: KeyboardEvent) => {
    const to = { ArrowLeft: ms - 1000, ArrowRight: ms + 1000, Home: 0, End: total }[event.key]
    if (to === undefined) return
    event.preventDefault()
    event.stopPropagation()
    seek(Math.max(0, Math.min(total, to)))
  }
  return (
    <div className="sticky top-0 z-30 flex border-b border-hairline bg-white">
      <div className="sticky left-0 z-10 shrink-0 bg-white" style={{ width: NAMES }} />
      <div role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={Math.round(total / 1000)} aria-valuenow={Math.round(ms / 1000)} aria-valuetext={clock(ms, true)} onKeyDown={keys} {...pointer}
        className={cx('relative h-7 cursor-pointer touch-none', FOCUS)} style={{ width }}>
        {Array.from({ length: Math.floor(width / px / 1000 / every) + 1 }, (_, i) => i * every).map((second) => (
          <span key={second} className="absolute bottom-0 border-l border-zinc-300 pl-1 text-[11px] leading-5 text-ink-muted tabular-nums" style={{ left: second * 1000 * px }}>{clock(second * 1000)}</span>
        ))}
      </div>
    </div>
  )
}

function Needle({ playhead, px }: { playhead: Playhead; px: number }) {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-30 w-0.5 bg-red-600" style={{ left: NAMES - 1, transform: `translateX(${usePlayhead(playhead) * px}px)` }} />
}

function Clock({ playhead, total }: { playhead: Playhead; total: number }) {
  return <span className="mx-auto shrink-0 px-2 text-xs text-ink tabular-nums">{clock(usePlayhead(playhead), true)} / {clock(total, true)}</span>
}

function Wave({ item, file }: { item: AudioItem; file: VideoMedia | undefined }) {
  if (!file?.waveform.length || !file.durationMs) return null
  const perMs = file.waveform.length / file.durationMs
  const part = file.waveform.slice(Math.floor(item.trimStartMs * perMs), Math.ceil((item.trimStartMs + item.durationMs) * perMs))
  // At most 300 bars: wider ones add nothing to see.
  const step = Math.max(1, Math.ceil(part.length / 300))
  const bars = Array.from({ length: Math.ceil(part.length / step) }, (_, i) => Math.max(...part.slice(i * step, (i + 1) * step)))
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${bars.length} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full text-current opacity-25">
      <path fill="currentColor" d={bars.map((bar, i) => `M${i} ${50 - bar / 2}h.7v${Math.max(2, bar)}h-.7z`).join('')} />
    </svg>
  )
}
