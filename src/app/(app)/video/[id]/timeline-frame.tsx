'use client'

import { useTranslations } from 'next-intl'
import { useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { cx, FOCUS } from './controls'

const MIN = 190
const noChange = () => () => undefined

/** A size the owner chose by dragging; the browser remembers it. */
function useSize(key: string) {
  const stored = () => { try { return localStorage.getItem(key) } catch { return null } }
  const before = Number(useSyncExternalStore(noChange, stored, () => null)) || null
  const [chosen, setChosen] = useState<number | null>(null)
  const set = (next: number) => {
    setChosen(next)
    try { localStorage.setItem(key, String(next)) } catch { /* Without storage it only lasts until the page is left. */ }
  }
  return [chosen ?? before, set] as const
}

/** The edge that is dragged, or moved with the arrow keys. `grow` is +1 where the box grows to the right or down. */
function Edge({ box, side, grow, label, min, most, now, set, className }: {
  box: RefObject<HTMLDivElement | null>; side: 'width' | 'height'; grow: 1 | -1; label: string; min: number; most: () => number; now: number | undefined; set: (size: number) => void; className: string
}) {
  const from = useRef<{ at: number; size: number } | null>(null)
  const wide = side === 'width'
  const current = () => (wide ? box.current?.offsetWidth : box.current?.offsetHeight) ?? min
  const put = (size: number) => set(Math.round(Math.max(min, Math.min(most(), size))))
  const place = (event: { clientX: number; clientY: number }) => wide ? event.clientX : event.clientY
  const [less, more] = wide ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
  return (
    <div role="separator" tabIndex={0} aria-orientation={wide ? 'vertical' : 'horizontal'} aria-label={label} aria-valuemin={min} aria-valuenow={now}
      className={cx('group absolute z-20 flex touch-none items-center justify-center', wide ? 'inset-y-0 w-3 cursor-col-resize' : 'inset-x-0 h-3 cursor-row-resize', FOCUS, className)}
      onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); from.current = { at: place(event), size: current() } }}
      onPointerMove={(event) => { if (from.current) put(from.current.size + grow * (place(event) - from.current.at)) }}
      onPointerUp={() => { from.current = null }} onPointerCancel={() => { from.current = null }}
      onKeyDown={(event) => {
        if (event.key !== less && event.key !== more) return
        event.preventDefault()
        event.stopPropagation()
        put(current() + (event.key === more ? 16 : -16) * grow)
      }}>
      <span aria-hidden="true" className={cx('rounded-full group-hover:bg-accent', wide ? 'h-10 w-1' : 'h-1 w-10 bg-zinc-300')} />
    </div>
  )
}

/** The room of the timeline. */
export function TimelineFrame({ children }: { children: ReactNode }) {
  const t = useTranslations('video.editor')
  const box = useRef<HTMLDivElement>(null)
  const [height, set] = useSize('carousely.video.timeline')
  return (
    <div ref={box} className="relative max-h-[60%] shrink-0 [&>section]:h-full" style={{ height: height ?? 'min(330px, 42%)', minHeight: MIN }}>
      <Edge box={box} side="height" grow={-1} label={t('timelineHeight')} min={MIN} most={() => (box.current?.parentElement?.clientHeight ?? 800) * 0.6} now={height ?? 330} set={set} className="-top-2" />
      {children}
    </div>
  )
}

const SIDES = { left: { key: 'carousely.video.left', width: 'clamp(328px, 33vw, 452px)', min: 320, most: 0.44 }, right: { key: 'carousely.video.right', width: 'clamp(264px, 26vw, 372px)', min: 264, most: 0.32 } } as const

/** The room of a panel beside the picture, which always keeps a part of the window for itself. */
export function SideFrame({ side, children }: { side: keyof typeof SIDES; children: ReactNode }) {
  const t = useTranslations('video.editor')
  const box = useRef<HTMLDivElement>(null)
  const { key, width, min, most } = SIDES[side]
  const [size, set] = useSize(key)
  return (
    <div ref={box} className="relative shrink-0" style={{ width: size ?? width, minWidth: min, maxWidth: `${most * 100}%` }}>
      {children}
      <Edge box={box} side="width" grow={side === 'left' ? 1 : -1} label={t(side === 'left' ? 'leftWidth' : 'rightWidth')} min={min} most={() => window.innerWidth * most} now={size ?? undefined} set={set} className={side === 'left' ? '-right-2' : '-left-2'} />
    </div>
  )
}
