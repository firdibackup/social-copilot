'use client'

import { useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { useRef, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import { plainUrl } from '@/lib/video/client'
import type { AudioItem, Media } from '@/lib/video/doc'
import { clampMove, dropIndex, frameAtOrAfter, itemSpan, moveMany, showClipAt, snapMany } from '@/lib/video/engine/arrange'
import { CAPTIONS_ID, hasLayer, landing, moveLane, moveToSpot, spotFor, type Spot } from '@/lib/video/engine/layers'
import { reorderClip, snap, snapMove, snapPoints, trim } from '@/lib/video/engine/edit'
import { pointTimes } from '@/lib/video/engine/keyframes'
import type { VideoMedia } from '@/lib/video/options'
import { canLower } from '@/lib/video/stack'
import { clipSpans } from '@/lib/video/timeline'
import { clock, cx, FOCUS } from './controls'
import { useEditor } from './editor-context'
import { shelfAt, shelves } from './timeline-rows'
import { sourceLength } from './source-length'
import type { useCommands } from './timeline-commands'
import { useFilmstrip } from './use-filmstrip'

const SNAP_PX = 8
const SLOP = 3
/** How far a drag that began along the other way goes before it also counts for this one. */
const HOLD = 14

/** What a drag shows while it lasts. */
export interface DragState {
  /** The time an edge is stuck to. */
  guide?: number | null
  /** The new time and length of what is being trimmed. */
  tip?: { ms: number; text: string }
  /** What is being carried along the clips, the place it would take, and where the pointer is from the start of the track. */
  reorder?: { id: string; index: number; x: number }
  /** The item or the row being carried to another layer, where it would land, and the pointer's height among the rows. A clip has a new start there. */
  lane?: { id?: string; row?: number; spot: Spot | null; y: number; startMs?: number }
}
export interface MenuAt { x: number; y: number; id: string }

export type Gestures = ReturnType<typeof useGestures>

export function useGestures({ px, snapOn, label, setDrag, openMenu, origin, scroller, rows, clips, commands }: {
  px: number; snapOn: boolean; label: number
  setDrag: (drag: DragState | null) => void; openMenu: (at: MenuAt) => void
  origin: RefObject<HTMLDivElement | null>; scroller: RefObject<HTMLDivElement | null>; rows: RefObject<HTMLDivElement | null>; clips: RefObject<HTMLDivElement | null>
  commands: Pick<ReturnType<typeof useCommands>, 'lift' | 'lower'>
}) {
  const { selection, select, toggleSelected, latest, edit, playhead, playing, seek, locked, files, seconds } = useTimelineEditor()
  const strokes = useRef(0)
  const dragged = useRef(false)

  /**
   * Follows the pointer until it is let go. Listeners sit on the window: an item that changes row would lose a capture.
   * What can change layer also follows it `up` and down. A drag along one way counts for the other only once it clearly goes there too.
   */
  const follow = (event: ReactPointerEvent, move: (dx: number, next: PointerEvent, risen: boolean) => void, end?: () => void, up: 'no' | 'also' | 'only' = 'no') => {
    const { clientX, clientY, pointerId } = event
    const scrolled = scroller.current?.scrollLeft ?? 0
    let moved = false
    let sideways = false
    let risen = false
    const onMove = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return
      const [far, high] = [Math.abs(next.clientX - clientX), Math.abs(next.clientY - clientY)]
      if (!moved) {
        moved = far > SLOP || (up !== 'no' && high > SLOP)
        sideways = moved && up !== 'only' && (up === 'no' || far >= high)
        risen = moved && up !== 'no' && !sideways
      }
      if (!moved) return
      sideways ||= up !== 'only' && far > HOLD
      risen ||= up !== 'no' && high > HOLD
      dragged.current = true
      const view = scroller.current
      if (view) {
        const box = view.getBoundingClientRect()
        if (sideways && next.clientX > box.right - 32) view.scrollLeft += 12
        else if (sideways && next.clientX < box.left + label + 16) view.scrollLeft -= 12
        // Under the ruler and at the bottom edge the rows that don't fit come in.
        if (up !== 'no' && next.clientY > box.bottom - 16) view.scrollTop += 6
        else if (up !== 'no' && next.clientY < box.top + 36) view.scrollTop -= 6
      }
      move(sideways ? next.clientX - clientX + (view?.scrollLeft ?? 0) - scrolled : 0, next, risen)
    }
    const stop = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      setDrag(null)
      if (moved && next.type === 'pointerup') end?.()
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  /** The layer under the pointer in the project as it is now, and the pointer's height among the rows. */
  const under = ({ clientY }: PointerEvent) => {
    const y = clientY - (rows.current?.getBoundingClientRect().top ?? 0)
    return { y, ...shelfAt(shelves(latest()).rows, y) }
  }

  /** How far along the track the pointer is. */
  const along = ({ clientX }: PointerEvent) => clientX - (origin.current?.getBoundingClientRect().left ?? 0)

  /** A row is carried by its name. */
  const pressRow = (event: ReactPointerEvent, row: number) => {
    event.stopPropagation()
    dragged.current = false
    if (event.button !== 0 || locked) return
    let spot: { gap: number } | null = null
    follow(event, (_, next) => {
      const { y, at, share } = under(next)
      const gap = Math.max(0, share < 0.5 ? at + 1 : at)
      spot = gap === row || gap === row + 1 ? null : { gap }
      setDrag({ lane: { row, spot, y } })
    }, () => { const to = spot; if (to) edit((now) => moveLane(now, row, to.gap)) }, 'only')
  }

  const press = (event: ReactPointerEvent, id: string) => {
    event.stopPropagation()
    dragged.current = false
    if (event.button !== 0) return
    // On a Mac, Ctrl+click is the right click.
    if (event.ctrlKey && navigator.platform.startsWith('Mac')) return
    if (event.shiftKey || event.metaKey || event.ctrlKey) {
      dragged.current = true
      return toggleSelected(id)
    }
    const was = selection.includes(id)
    // A finger scrolls the timeline; it moves an item only once that item is selected.
    if (event.pointerType === 'touch' && !was) return
    if (!was) select(id)
    if (locked) return
    const base = latest()
    const spans = clipSpans(base)
    const tag = `drag:${++strokes.current}`
    const clip = spans.find((span) => span.clip.id === id)
    if (clip) {
      const [lengthMs, points] = [clip.endMs - clip.startMs, snapPoints(base, id, playhead.get())]
      let index = clip.index
      let over: { atMs?: number; spot: Spot } | null = null
      follow(event, (dx, next, risen) => {
        over = null
        // Carried up out of the track it goes on top of the other clips.
        if (risen && next.clientY < (clips.current?.getBoundingClientRect().top ?? 0)) {
          const raw = clip.startMs + dx / px
          const found = dx && snapOn && !next.altKey ? snapMove(raw, lengthMs, points, SNAP_PX / px) : { startMs: raw, snappedTo: null }
          const startMs = Math.max(0, found.startMs)
          const { y, at, share } = under(next)
          const spot = landing(base, [startMs, startMs + lengthMs], at, share)
          over = { spot, ...(dx && { atMs: startMs }) }
          return setDrag({ guide: found.startMs < 0 ? null : found.snappedTo, lane: { id, spot, y, startMs } })
        }
        const x = along(next)
        index = dropIndex(base, id, x / px)
        setDrag({ reorder: { id, index, x } })
      }, () => { if (over) commands.lift(id, over); else edit(() => reorderClip(base, id, index), tag) }, 'also')
      return
    }
    // Several selected items travel together; clips stay where the track puts them.
    const group = (was ? selection : [id]).filter((one) => one !== CAPTIONS_ID && !spans.some((span) => span.clip.id === one))
    const points = snapPoints(base, new Set(group), playhead.get())
    const layered = (was ? selection : [id]).length === 1 && hasLayer(base, [id])
    const item = layered ? base.overlays.find((overlay) => overlay.id === id) : undefined
    let spot: Spot | null = null
    let shifted = false
    let among: number | null = null
    follow(event, (dx, next, risen) => {
      const track = clips.current?.getBoundingClientRect()
      const x = along(next)
      // Carried down onto the track it goes in between the clips.
      among = risen && item && canLower(item) && base.clips.length && track && next.clientY >= track.top && next.clientY <= track.bottom ? x / px : null
      if (among !== null) {
        spot = null
        return setDrag({ reorder: { id, index: dropIndex(base, id, among), x } })
      }
      const delta = dx / px
      const found = snapOn && !next.altKey ? snapMany(base, group, delta, points, SNAP_PX / px) : { deltaMs: delta, snappedTo: null }
      shifted ||= dx !== 0 && group.length > 0
      if (shifted) edit(() => moveMany(base, group, found.deltaMs), tag)
      // At the start of the timeline the group stops short of the point it would have stuck to.
      const guide = Math.abs(clampMove(base, group, found.deltaMs) - found.deltaMs) < 1 ? found.snappedTo : null
      const { y, at, share } = under(next)
      spot = risen ? spotFor(latest(), id, at, share) : null
      setDrag({ guide: shifted ? guide : null, lane: spot ? { id, spot, y } : undefined })
    }, () => {
      const to = spot
      if (among !== null) commands.lower(id, among, base, tag)
      else if (to) edit((now) => moveToSpot(now, id, to), tag)
    }, layered ? 'also' : 'no')
  }

  const trimFrom = (event: ReactPointerEvent, id: string, edge: 'start' | 'end') => {
    event.stopPropagation()
    dragged.current = true
    if (event.button !== 0 || locked || (event.pointerType === 'touch' && !selection.includes(id))) return
    if (!selection.includes(id)) select(id)
    const base = latest()
    const span = itemSpan(base, id)
    if (!span) return
    const points = snapPoints(base, id, playhead.get())
    // A clip's start stays where it is on the track: what moves while its head is trimmed is its end.
    const head = span.clip && edge === 'start'
    const follows = span.clip || edge === 'end' ? 'endMs' : 'startMs'
    const from = span[follows]
    const sign = head ? -1 : 1
    const tag = `drag:${++strokes.current}`
    follow(event, (dx, next) => {
      const target = from + (sign * dx) / px
      const found = snapOn && !next.altKey ? snap(target, points, SNAP_PX / px) : { ms: target, snappedTo: null }
      const result = trim(base, id, edge, sign * (found.ms - from), sourceLength(base, id, files))
      edit(() => result, tag)
      const after = itemSpan(result, id)!
      setDrag({
        guide: Math.abs(after[follows] - found.ms) < 1 ? found.snappedTo : null,
        tip: { ms: after[follows], text: `${clock(after[follows], true)} · ${seconds(after.endMs - after.startMs)}` },
      })
    })
  }

  /** A click on one thing: a picked clip is also put on screen, unless the video is running. */
  const pick = (id: string) => {
    select(id)
    const at = playing ? null : showClipAt(latest(), id, playhead.get())
    if (at !== null) seek(at)
  }

  const click = (event: ReactMouseEvent, id: string) => {
    event.stopPropagation()
    const several = event.shiftKey || event.metaKey || event.ctrlKey
    // A click with no pointer behind it comes from Enter or Space on the item.
    if (event.detail === 0) return several ? toggleSelected(id) : pick(id)
    if (!dragged.current && !several) pick(id)
  }

  const menu = (event: ReactMouseEvent, id: string) => {
    event.preventDefault()
    event.stopPropagation()
    if (!selection.includes(id)) select(id)
    const box = event.currentTarget.getBoundingClientRect()
    openMenu({ x: event.clientX || box.left + 8, y: event.clientY || box.bottom, id })
  }

  return { press, pressRow, trim: trimFrom, click, menu, dragged: () => dragged.current }
}

/** The editor, plus seconds written the way the owner's language writes them. */
function useTimelineEditor() {
  const editor = useEditor()
  const t = useTranslations('video.kanvas')
  return { ...editor, seconds: (ms: number) => t('seconds', { value: (ms / 1000).toLocaleString(editor.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) }
}

interface ItemProps {
  id: string; name: string; startMs: number; lengthMs: number; left: number; width: number; top: number; height: number
  look: string; style?: CSSProperties; faded?: boolean; open?: () => void; gestures: Gestures; children?: ReactNode
}

/** One thing on a track: press to select and drag, pull an edge to trim. */
export function Item({ id, name, startMs, lengthMs, left, width, top, height, look, style, faded, open, gestures, children }: ItemProps) {
  const { selection, seconds } = useTimelineEditor()
  const t = useTranslations('video.timeline')
  const on = selection.includes(id)
  return (
    <div className={cx('group absolute rounded-md', on && 'z-[5] outline-2 outline-accent', faded && 'opacity-40')} style={{ left, width, top, height, touchAction: on ? 'none' : 'pan-x pan-y' }}>
      {/* The mark lets Space play the video while an item has the focus. */}
      <button type="button" data-item="" aria-pressed={on} aria-label={t('item', { name, start: clock(startMs, true), seconds: seconds(lengthMs) })}
        onPointerDown={(event) => gestures.press(event, id)} onClick={(event) => gestures.click(event, id)} onContextMenu={(event) => gestures.menu(event, id)} onDoubleClick={open}
        className={cx('relative block size-full cursor-grab overflow-hidden rounded-md text-left text-[11px] leading-none font-medium', look, FOCUS)} style={{ touchAction: 'inherit', ...style }}>{children}</button>
      {width > 30 && (['start', 'end'] as const).map((edge) => (
        <span key={edge} aria-hidden="true" onPointerDown={(event) => gestures.trim(event, id, edge)} onClick={(event) => event.stopPropagation()}
          className={cx('absolute inset-y-0 z-10 flex w-3.5 cursor-ew-resize', on && 'touch-none', edge === 'start' ? 'left-0 justify-start' : 'right-0 justify-end')}>
          <span className={cx('flex h-full w-2.5 items-center justify-center', edge === 'start' ? 'rounded-l-[5px]' : 'rounded-r-[5px]', on ? 'bg-accent' : 'bg-black/45 opacity-0 group-hover:opacity-100')}><span className="h-3 w-0.5 rounded bg-[#fff]" /></span>
        </span>
      ))}
    </div>
  )
}

/** The points of a selected item, on its lower edge; a click moves the playhead there. */
export function Points({ startMs, frames, px, top }: { startMs: number; frames: Parameters<typeof pointTimes>[0]; px: number; top: number }) {
  const { seek, seconds } = useTimelineEditor()
  const t = useTranslations('video.kanvas')
  return pointTimes(frames).map((ms) => (
    <button key={ms} type="button" aria-label={t('keyframeAt', { seconds: seconds(ms) })} title={t('keyframeAt', { seconds: seconds(ms) })}
      onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); seek(frameAtOrAfter(startMs + ms)) }}
      className={cx('absolute z-20 flex size-4 -translate-x-1/2 items-center justify-center', FOCUS)} style={{ left: (startMs + ms) * px, top: top - 10 }}>
      <span aria-hidden="true" className="size-[7px] rotate-45 border border-[#fff] bg-accent" />
    </button>
  ))
}

/** The file's own pictures, side by side; a video shows what plays at each place. */
export function Film({ media, file, width, height, msPerPx }: { media: Media; file: VideoMedia | undefined; width: number; height: number; msPerPx: number }) {
  const moving = media.kind === 'video'
  const frames = useFilmstrip(moving ? file?.id ?? null : null, moving ? file?.url ?? null : null)
  if (media.kind === 'color') {
    return <span aria-hidden="true" className="absolute inset-0" style={{ background: media.to ? `linear-gradient(90deg, ${media.color}, ${media.to})` : media.color }} />
  }
  const still = file?.posterUrl ?? (file?.kind === 'image' ? file.url : null)
  if (!frames.length || media.kind !== 'video' || !file?.durationMs) {
    return <span aria-hidden="true" className="absolute inset-0" style={still ? { backgroundImage: `url("${plainUrl(still)}")`, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x' } : undefined} />
  }
  const tile = Math.max(28, Math.min(80, file.width && file.height ? (height * file.width) / file.height : 40))
  const { trimStartMs, speed } = media
  return (
    <span aria-hidden="true" className="absolute inset-0 flex overflow-hidden">
      {Array.from({ length: Math.min(80, Math.ceil(width / tile)) }, (_, i) => {
        const at = trimStartMs + (i + 0.5) * tile * msPerPx * speed
        const frame = frames[Math.max(0, Math.min(frames.length - 1, Math.floor((at / file.durationMs) * frames.length)))]
        // eslint-disable-next-line @next/next/no-img-element -- a picture made in the browser a moment ago
        return <img key={i} src={frame} alt="" draggable={false} className="h-full shrink-0 object-cover" style={{ width: tile }} />
      })}
    </span>
  )
}

export function Wave({ item, file, className }: { item: AudioItem; file: VideoMedia | undefined; className?: string }) {
  if (!file?.waveform.length || !file.durationMs) return null
  const perMs = file.waveform.length / file.durationMs
  // Music shorter than its item starts over, as it does in the video.
  const count = Math.max(8, Math.min(300, Math.round(item.durationMs / 60)))
  const bars = Array.from({ length: count }, (_, i) => file.waveform[Math.floor((item.trimStartMs + (i / count) * item.durationMs) * perMs) % file.waveform.length])
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${count} 100`} preserveAspectRatio="none" className={cx('pointer-events-none absolute inset-x-0 bottom-0.5 w-full opacity-50', className)}>
      <path fill="currentColor" d={bars.map((bar, i) => `M${i + 0.15} 100v-${Math.max(8, bar)}h.7v${Math.max(8, bar)}z`).join('')} />
    </svg>
  )
}

/** A button in an empty row that puts the first thing there. */
export function Ghost({ top = 0, height = '100%', onClick, children }: { top?: number; height?: number | string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); onClick() }} style={{ top, height }}
      className={cx('absolute left-1 flex items-center gap-1.5 rounded-md border border-dashed border-zinc-300 px-3 text-xs font-medium whitespace-nowrap text-ink-muted hover:border-accent hover:text-accent-deep', FOCUS)}>
      <Plus size={13} aria-hidden="true" />{children}
    </button>
  )
}
