'use client'

import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { usePathname, useRouter } from 'next/navigation'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { resolveLocale } from '@/i18n/locale-config'
import { tourPlacement, visibleTourSteps, type TourRect } from '@/lib/tour'
import { inlineParts, TOUR_EVENT, tourSteps, type TourStep } from '@/lib/guide'
import { MimoMascot } from './mimo-mascot'

/** Seen once on this device: finished or closed. ?tur=1 and the TOUR_EVENT start it again. */
const DONE_KEY = 'carousely.tour.v1'
/** Below this width the card is a bottom sheet. */
const SHEET_WIDTH = 700
const GAP = 6

/**
 * The app tour: Mimo points at one part of the screen at a time (data-tour="…" on the element), with a card saying
 * "Langkah 3 dari 12", Kembali and Lanjut. It starts once on the first visit, from the guide's "Mulai tur" (?tur=1)
 * and on TOUR_EVENT. A step whose element isn't on screen (e.g. Analitik on a phone) is left out of the count.
 */
export function ProductTour() {
  const locale = resolveLocale(useLocale())
  const t = useTranslations('guide.tour')
  const router = useRouter()
  const pathname = usePathname()
  const [steps, setSteps] = useState<TourStep[] | null>(null)
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<TourRect | null>(null)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [cardSize, setCardSize] = useState({ width: 0, height: 0 })
  const card = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  /** The step whose Lanjut button got focus. */
  const focused = useRef<TourStep | null>(null)
  const titleId = useId()
  const bodyId = useId()

  const start = useCallback(() => {
    const found = visibleTourSteps(tourSteps(locale), (target) => findTarget(target) !== null)
    if (found.length === 0) return
    focused.current = null
    setIndex(0)
    setSteps(found)
  }, [locale])

  const finish = useCallback(() => {
    try { window.localStorage.setItem(DONE_KEY, '1') } catch { /* private mode: it may show again */ }
    setSteps(null)
    setRect(null)
  }, [])

  // ?tur=1 (the guide's button), the event, or a first visit.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    let timer: number | undefined
    if (params.get('tur') === '1') {
      params.delete('tur')
      const query = params.toString()
      router.replace(`${pathname}${query ? `?${query}` : ''}`, { scroll: false })
      timer = window.setTimeout(start, 400)
    } else {
      let seen = true
      try { seen = window.localStorage.getItem(DONE_KEY) === '1' } catch { /* no storage: don't nag */ }
      // After the page has painted its menus, so the first target can be found.
      if (!seen) timer = window.setTimeout(start, 1200)
    }
    window.addEventListener(TOUR_EVENT, start)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener(TOUR_EVENT, start)
    }
    // Once per mount: the guide lives outside the app's layout, so its "Mulai tur" link mounts this afresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start])

  const step = steps?.[index] ?? null

  // Follow the element: scrolled into view on each step, measured again on scroll and resize.
  useEffect(() => {
    if (!step) return
    const element = step.target ? findTarget(step.target) : null
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    element?.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' })
    let frame = 0
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        setViewport({ width: window.innerWidth, height: window.innerHeight })
        const box = element?.getBoundingClientRect()
        setRect(box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null)
      })
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [step])

  useLayoutEffect(() => {
    if (!card.current) return
    const { offsetWidth: width, offsetHeight: height } = card.current
    setCardSize((size) => (size.width === width && size.height === height ? size : { width, height }))
  }, [step, viewport.width])

  // Once per step, after the card is placed: a hidden (not yet measured) button can't take focus.
  useEffect(() => {
    const button = primary.current
    if (!step || focused.current === step || !button || getComputedStyle(button).visibility === 'hidden') return
    button.focus({ preventScroll: true })
    focused.current = step
  }, [step, cardSize, viewport])

  if (!steps || !step) return null
  const last = index === steps.length - 1
  const sheet = viewport.width > 0 && viewport.width < SHEET_WIDTH
  const next = () => (last ? finish() : setIndex(index + 1))
  const back = () => setIndex(Math.max(0, index - 1))
  const hole = rect && { top: rect.top - GAP, left: rect.left - GAP, width: rect.width + GAP * 2, height: rect.height + GAP * 2 }
  const place = !sheet ? tourPlacement(hole, cardSize, viewport) : null
  const cardStyle: CSSProperties = sheet ? {} : place ? { top: place.top, left: place.left } : { visibility: 'hidden' }

  return createPortal(
    <div
      className="fixed inset-0 z-[100]"
      onKeyDown={(event) => {
        if (event.key === 'Escape') finish()
        else if (event.key === 'ArrowRight') next()
        else if (event.key === 'ArrowLeft') back()
        else if (event.key === 'Tab') trapFocus(event, card.current)
      }}
    >
      {/* Clicks outside the card go nowhere: the tour is a walk-through, not a shortcut. */}
      <div aria-hidden="true" className={`absolute inset-0 ${hole ? '' : 'bg-[rgba(23,24,39,0.58)]'}`} />
      {hole && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[14px] transition-all duration-[350ms] ease-out motion-reduce:transition-none"
          style={{ ...hole, boxShadow: '0 0 0 3px #fff, 0 0 0 9px rgb(233 229 255 / 0.85), 0 0 0 9999px rgb(23 24 39 / 0.58)' }}
        >
          <span className="absolute -inset-[9px] animate-ping rounded-[20px] border-2 border-lavender opacity-60 [animation-duration:1.6s] motion-reduce:hidden" />
        </div>
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        style={cardStyle}
        className={sheet
          ? 'animate-modal-in absolute inset-x-0 bottom-0 rounded-t-3xl bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-[0_-18px_40px_-20px_rgb(20_21_31/0.45)]'
          : 'animate-modal-in absolute w-[min(460px,calc(100vw-32px))] rounded-[22px] bg-white px-6 pt-5 pb-5 text-ink shadow-[0_24px_60px_-12px_rgb(20_21_31/0.4)] transition-[top,left] duration-[350ms] ease-out motion-reduce:transition-none'}
      >
        {sheet && <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-10 rounded-full bg-zinc-200" />}
        <div className="flex items-center gap-3">
          <MimoMascot size={40} mood="smile" still />
          <p className="flex-1 text-xs font-semibold tracking-[0.12em] text-accent uppercase">{t('stepOf', { current: index + 1, total: steps.length })}</p>
          <button type="button" onClick={finish} aria-label={t('close')}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-hairline text-ink-muted hover:bg-zinc-50 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <h2 id={titleId} className="mt-3 font-display text-[22px] leading-snug font-extrabold tracking-[-0.02em]">{step.title}</h2>
        <p id={bodyId} className="mt-1.5 text-[15.5px] leading-relaxed text-ink-muted">
          {inlineParts(step.body).map((part, i) => (part.bold ? <strong key={i} className="font-semibold text-ink">{part.text}</strong> : <span key={i}>{part.text}</span>))}
        </p>
        <div aria-hidden="true" className="mt-4 flex gap-1">
          {steps.map((_, i) => <span key={i} className={`h-[5px] flex-1 rounded-full ${i <= index ? 'bg-accent' : 'bg-zinc-200'}`} />)}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {!sheet && !last && (
            <button type="button" onClick={finish} className="mr-auto text-sm text-ink-muted underline underline-offset-4 hover:text-ink">{t('skip')}</button>
          )}
          <button type="button" onClick={back} disabled={index === 0}
            className={`${sheet ? 'flex-1' : last ? 'ml-auto' : ''} inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-hairline bg-white px-4 text-sm font-semibold text-ink hover:bg-zinc-50 disabled:opacity-40`}>
            <ArrowLeft size={16} aria-hidden="true" /> {t('back')}
          </button>
          <button ref={primary} type="button" onClick={next}
            className={`${sheet ? 'flex-[1.4]' : ''} inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}>
            {last ? <>{t('done')} <Check size={16} aria-hidden="true" /></> : <>{t('next')} <ArrowRight size={16} aria-hidden="true" /></>}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The first element on screen for a data-tour value: the sidebar's on a desktop, the bottom bar's on a phone. */
function findTarget(target: string): HTMLElement | null {
  if (!target) return null
  for (const element of document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(target)}"]`)) {
    if (element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden') return element
  }
  return null
}

function trapFocus(event: React.KeyboardEvent, root: HTMLElement | null) {
  const items = root ? [...root.querySelectorAll<HTMLElement>('button:not([disabled])')] : []
  if (items.length === 0) return
  const first = items[0]
  const lastItem = items[items.length - 1]
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); lastItem.focus() }
  else if (!event.shiftKey && document.activeElement === lastItem) { event.preventDefault(); first.focus() }
}
