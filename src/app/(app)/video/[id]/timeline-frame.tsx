'use client'

import { useTranslations } from 'next-intl'
import { useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { cx, FOCUS } from './controls'

const KEY = 'carousely.video.timeline'
const MIN = 190
const noChange = () => () => undefined
const stored = () => { try { return localStorage.getItem(KEY) } catch { return null } }

/** The room of the timeline, which the owner can make higher or lower; the browser remembers it. */
export function TimelineFrame({ children }: { children: ReactNode }) {
  const t = useTranslations('video.editor')
  const box = useRef<HTMLDivElement>(null)
  const before = Number(useSyncExternalStore(noChange, stored, () => null)) || null
  const [chosen, setChosen] = useState<number | null>(null)
  const height = chosen ?? before
  const from = useRef<{ y: number; height: number } | null>(null)

  const set = (next: number) => {
    const most = (box.current?.parentElement?.clientHeight ?? 800) * 0.6
    const fits = Math.round(Math.max(MIN, Math.min(most, next)))
    setChosen(fits)
    try { localStorage.setItem(KEY, String(fits)) } catch { /* Without storage it only lasts until the page is left. */ }
  }
  const current = () => box.current?.offsetHeight ?? MIN
  return (
    <div ref={box} className="relative max-h-[60%] shrink-0 [&>section]:h-full" style={{ height: height ?? 'min(316px, 40%)', minHeight: MIN }}>
      <div role="separator" tabIndex={0} aria-orientation="horizontal" aria-label={t('timelineHeight')} aria-valuemin={MIN} aria-valuenow={height ?? 316}
        className={cx('group absolute inset-x-0 -top-1.5 z-20 flex h-3 cursor-row-resize touch-none items-center justify-center', FOCUS)}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); from.current = { y: event.clientY, height: current() } }}
        onPointerMove={(event) => { if (from.current) set(from.current.height + from.current.y - event.clientY) }}
        onPointerUp={() => { from.current = null }} onPointerCancel={() => { from.current = null }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          set(current() + (event.key === 'ArrowUp' ? 16 : -16))
        }}>
        <span aria-hidden="true" className="h-1 w-10 rounded-full bg-zinc-300 group-hover:bg-zinc-400" />
      </div>
      {children}
    </div>
  )
}
