'use client'

import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { resolveLocale } from '@/i18n/locale-config'
import { centredTourSteps, scrollIntoBand, sheetSide, tourPlacement, visibleShare, visibleTourSteps, waitForTargets, type TourRect } from '@/lib/tour'
import { guideImage, tourVideo } from '@/lib/panduan-images'
import { APP_TOUR, findTour, firstVisitTour, inlineParts, TOUR_EVENT, type TourStep } from '@/lib/tours'
import { MimoMascot } from './mimo-mascot'

/** The app tour was seen on this device (finished or closed): it no longer starts by itself. */
const DONE_KEY = 'carousely.tour.v1'
/** The page tours seen on this device (a JSON list of slugs), each started by itself only on its page's first visit. */
const PAGES_KEY = 'carousely.tour.pages.v1'

function seenPages(): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(PAGES_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((slug): slug is string => typeof slug === 'string') : []
  } catch { return [] }
}
/** How long a tour waits for its page's elements, which stream in, looking every TARGET_POLL_MS. */
const TARGET_WAIT_MS = 5000
const TARGET_POLL_MS = 250
/** Below this width the card is a bottom sheet. */
const SHEET_WIDTH = 700
const GAP = 6
/** On a phone, a highlighted element scrolls to just under the page's 56 px header, above the sheet. */
const PHONE_TOP = 64

/**
 * The tours: Mimo points at one part of the screen at a time (data-tour="…" on the element), with a card saying
 * "Langkah 3 dari 12", Kembali and Lanjut. ?tur=<slug> starts that article's tour (the guide's "Mulai tur" and the
 * header's tour menu link to its page with it), TOUR_EVENT starts one on the open page, and the app tour starts once
 * on a first visit. A step whose element isn't on screen (e.g. Analitik on a phone) is left out of the count.
 */
export function ProductTour() {
  const locale = resolveLocale(useLocale())
  const t = useTranslations('guide.tour')
  const router = useRouter()
  const pathname = usePathname()
  const [steps, setSteps] = useState<TourStep[] | null>(null)
  /** The running tour's slug, marked seen when it ends. */
  const running = useRef<string | null>(null)
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<TourRect | null>(null)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [cardSize, setCardSize] = useState({ width: 0, height: 0 })
  /** Where a phone's sheet sits: at the top when the highlighted element is stuck to the bottom of the screen. */
  const [side, setSide] = useState<'bottom' | 'top'>('bottom')
  const card = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  /** The step whose Lanjut button got focus. */
  const focused = useRef<TourStep | null>(null)
  const titleId = useId()
  const bodyId = useId()

  const requested = useSearchParams().get('tur')
  const waiting = useRef(0)

  const start = useCallback((slug: string) => {
    const tour = findTour(slug, locale)
    if (!tour) return
    window.clearTimeout(waiting.current)
    const began = Date.now()
    let firstSeen: number | null = null
    // A step with a picture explains itself in the middle too: the tour doesn't wait for its element, it looks for it on its turn.
    const wanted = tour.steps.filter((step) => step.target && !step.image).length
    const attempt = () => {
      const found = visibleTourSteps(tour.steps, (target) => findTarget(target) !== null)
      const pointed = found.filter((step) => step.target && !step.image).length
      const now = Date.now()
      if (pointed > 0) firstSeen ??= now
      if (waitForTargets(pointed, wanted, now - began, firstSeen === null ? null : now - firstSeen, TARGET_WAIT_MS)) {
        waiting.current = window.setTimeout(attempt, TARGET_POLL_MS)
        return
      }
      focused.current = null
      running.current = tour.slug
      setIndex(0)
      // None of the page's elements is there (an empty state): the cards still explain, in the middle of the screen.
      setSteps(pointed === 0 && wanted > 0 ? centredTourSteps(tour.steps) : found)
    }
    attempt()
  }, [locale])

  const finish = useCallback(() => {
    try {
      window.localStorage.setItem(DONE_KEY, '1')
      const seen = seenPages()
      if (running.current && !seen.includes(running.current)) window.localStorage.setItem(PAGES_KEY, JSON.stringify([...seen, running.current]))
    } catch { /* private mode: it may show again */ }
    setSteps(null)
    setRect(null)
  }, [])

  // The app tour done to its end: this page's own tour follows at once, when it hasn't been seen.
  const complete = useCallback(() => {
    const ended = running.current
    finish()
    const page = firstVisitTour(window.location.pathname)
    try {
      if (ended === APP_TOUR && page && !seenPages().includes(page)) start(page)
    } catch { /* no storage: don't nag */ }
  }, [finish, start])

  // ?tur=<slug>: start it and drop the parameter, so a reload doesn't start it again.
  useEffect(() => {
    if (!requested) return
    const params = new URLSearchParams(window.location.search)
    params.delete('tur')
    const query = params.toString()
    router.replace(`${pathname}${query ? `?${query}` : ''}${window.location.hash}`, { scroll: false })
    start(requested)
  }, [requested, pathname, router, start])

  // A first visit: the app tour, once the page has painted its menus; after it, each page's own tour on its first visit.
  useEffect(() => {
    let next: string | null = null
    try {
      const page = firstVisitTour(pathname)
      next = window.localStorage.getItem(DONE_KEY) !== '1' ? APP_TOUR : page && !seenPages().includes(page) ? page : null
    } catch { /* no storage: don't nag */ }
    if (!next || new URLSearchParams(window.location.search).has('tur')) return
    const timer = window.setTimeout(() => start(next), 1200)
    return () => window.clearTimeout(timer)
  }, [pathname, start])

  useEffect(() => {
    const onStart = (event: Event) => start((event as CustomEvent<string | undefined>).detail ?? APP_TOUR)
    window.addEventListener(TOUR_EVENT, onStart)
    return () => {
      window.removeEventListener(TOUR_EVENT, onStart)
      window.clearTimeout(waiting.current)
    }
  }, [start])

  const step = steps?.[index] ?? null

  // Follow the element: scrolled into view on each step (on a phone, into the room above the sheet), measured again on
  // scroll and resize, and whenever the page around it changes size (Brand's showcase loading above it). A hidden
  // one is shown first by its step's reveal control (e.g. Brand's Visual tab), then looked up once that has painted.
  useEffect(() => {
    if (!step) return
    let element: HTMLElement | null = null
    let frame = 0
    let revealing = 0
    // Its first call only reports the sizes as they are, while a smooth scroll may still be on its way.
    let observed = false
    const layout = new ResizeObserver(() => {
      // Pushed out of sight by something loading around it: back into view, without the smooth scroll.
      if (observed && element && seenShare(element, card.current) === 0) align(false)
      observed = true
      measure()
    })
    const align = (smooth: boolean) => {
      if (!element) return setSide('bottom')
      if (window.innerWidth >= SHEET_WIDTH) {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: smooth && !reduce ? 'smooth' : 'auto' })
        return
      }
      // At once, so where it lands can be measured: into its scrolling column first, then above the sheet.
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const sheetHeight = card.current?.offsetHeight ?? 0
      const by = scrollIntoBand(element.getBoundingClientRect(), { top: PHONE_TOP, bottom: window.innerHeight - sheetHeight - 12 })
      scroller(element)?.scrollBy({ top: by, behavior: 'instant' })
      setSide(sheetSide(element.getBoundingClientRect(), window.innerHeight, sheetHeight))
    }
    const point = () => {
      element = step.target ? findTarget(step.target) : null
      align(true)
      for (let node = element; node && node !== document.body; node = node.parentElement) layout.observe(node)
      measure()
    }
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        setViewport((size) => (size.width === window.innerWidth && size.height === window.innerHeight ? size : { width: window.innerWidth, height: window.innerHeight }))
        const box = element?.getBoundingClientRect()
        setRect((old) => (box && old && old.top === box.top && old.left === box.left && old.width === box.width && old.height === box.height
          ? old : box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null))
      })
    }
    const reveal = step.target && step.reveal && !findTarget(step.target) ? findTarget(step.reveal) : null
    if (reveal) {
      reveal.click()
      revealing = window.setTimeout(point, 80)
    } else point()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.clearTimeout(revealing)
      cancelAnimationFrame(frame)
      layout.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [step])

  // Esc closes the tour wherever focus is (a click on the dimmed page takes it off the card).
  useEffect(() => {
    if (!steps) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') finish() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [steps, finish])

  // Measured again whenever the card grows after its step painted (its picture or font loading), so it stays on screen.
  useLayoutEffect(() => {
    const element = card.current
    if (!element) return
    const measure = () => {
      const { offsetWidth: width, offsetHeight: height } = element
      setCardSize((size) => (size.width === width && size.height === height ? size : { width, height }))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [step, viewport.width])

  // Once per step, after the card is placed: a hidden (not yet measured) button can't take focus.
  useEffect(() => {
    const button = primary.current
    if (!step || focused.current === step || !button || getComputedStyle(button).visibility === 'hidden') return
    button.focus({ preventScroll: true })
    focused.current = step
  }, [step, cardSize, viewport])

  if (!steps || !step) return null
  const sheet = viewport.width > 0 && viewport.width < SHEET_WIDTH
  const image = guideImage(step.image, locale)
  const video = tourVideo(step.video, locale)
  const still = video !== null && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const pictureClass = `mt-3 block w-full rounded-xl border border-hairline bg-zinc-50 object-contain ${sheet ? 'max-h-[28dvh]' : 'max-h-[min(240px,32dvh)]'}`
  const last = index === steps.length - 1
  const next = () => (last ? complete() : setIndex(index + 1))
  const back = () => setIndex(Math.max(0, index - 1))
  const hole = rect && { top: rect.top - GAP, left: rect.left - GAP, width: rect.width + GAP * 2, height: rect.height + GAP * 2 }
  const place = !sheet ? tourPlacement(hole, cardSize, viewport) : null
  const cardStyle: CSSProperties = sheet ? {} : place ? { top: place.top, left: place.left } : { visibility: 'hidden' }
  const top = sheet && side === 'top'

  return createPortal(
    <div
      className="fixed inset-0 z-[100]"
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight') next()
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
        className={top
          ? 'animate-modal-in absolute inset-x-0 top-0 max-h-[85dvh] overflow-y-auto rounded-b-3xl bg-white px-5 pt-[calc(1rem+env(safe-area-inset-top))] pb-5 text-ink shadow-[0_18px_40px_-20px_rgb(20_21_31/0.45)]'
          : sheet
          ? 'animate-modal-in absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-white px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-[0_-18px_40px_-20px_rgb(20_21_31/0.45)]'
          : 'animate-modal-in absolute max-h-[calc(100dvh-32px)] w-[min(460px,calc(100vw-32px))] overflow-y-auto rounded-[22px] bg-white px-6 pt-5 pb-5 text-ink shadow-[0_24px_60px_-12px_rgb(20_21_31/0.4)] transition-[top,left] duration-[350ms] ease-out motion-reduce:transition-none'}
      >
        {sheet && !top && <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-10 rounded-full bg-zinc-200" />}
        <div className="flex items-center gap-3">
          <MimoMascot size={40} mood="smile" still />
          <p className="flex-1 text-xs font-semibold tracking-[0.12em] text-accent uppercase">{t('stepOf', { current: index + 1, total: steps.length })}</p>
          <button type="button" onClick={finish} aria-label={t('close')}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-hairline text-ink-muted hover:bg-zinc-50 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {video && !still ? (
          <video key={video.webm} autoPlay muted loop playsInline width={video.width} height={video.height} poster={video.poster}
            aria-label={step.alt ?? step.title} className={pictureClass}>
            <source src={video.webm} type="video/webm" />
            <source src={video.mp4} type="video/mp4" />
          </video>
        ) : video || image ? (
          // eslint-disable-next-line @next/next/no-img-element -- a static, already sized webp in /public
          <img src={video ? video.poster : image!.src} width={video ? video.width : image!.width} height={video ? video.height : image!.height}
            alt={step.alt ?? step.title} decoding="async" className={pictureClass} />
        ) : null}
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

/** The nearest parent that scrolls: the app's window never does, each page's column does. */
function scroller(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return null
}

/** How much of the element shows: on a phone, beside the sheet (above it, or below it at the top). */
function seenShare(element: HTMLElement, sheet: HTMLElement | null): number {
  const box = element.getBoundingClientRect()
  const height = window.innerWidth < SHEET_WIDTH ? sheet?.offsetHeight ?? 0 : 0
  return Math.max(visibleShare(box, { top: 0, bottom: window.innerHeight - height }), visibleShare(box, { top: height, bottom: window.innerHeight }))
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
