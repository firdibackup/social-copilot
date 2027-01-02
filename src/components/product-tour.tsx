'use client'

import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { resolveLocale } from '@/i18n/locale-config'
import { centredTourSteps, phoneCallout, phoneSheet, remainingTourSteps, scrollIntoBand, tourBeak, tourHole, tourKeys, tourPlacement, visibleShare, visibleTourSteps, waitForTargets, waitsForTarget, type TourRect } from '@/lib/tour'
import { guideImage, tourVideo } from '@/lib/panduan-images'
import { APP_TOUR, APP_TOUR_NEXT, awaited, findTour, inlineParts, pendingTours, skippedWith, TOUR_EVENT, tourForNow, tourHref, tourPageKey, type TourPage, type TourStep } from '@/lib/tours'
import { tellTourStep } from '@/lib/tour-events'
import { findTourTarget } from '@/lib/tour-target'
import { MimoMascot } from './mimo-mascot'

/**
 * What this account has seen on this device (tourKeys): done, the app tour (finished or closed), which then no longer
 * starts by itself; pages, the page tours seen (a JSON list of slugs), each started by itself only once.
 */
type TourKeys = ReturnType<typeof tourKeys>

function seenPages(keys: TourKeys): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(keys.pages) ?? '[]')
    return Array.isArray(value) ? value.filter((slug): slug is string => typeof slug === 'string') : []
  } catch { return [] }
}
/** How long a tour waits for its page's elements, which stream in, looking every TARGET_POLL_MS. */
const TARGET_WAIT_MS = 5000
const TARGET_POLL_MS = 250
/** When a tour starts by itself: after the page has painted, then looked at every so often for a later moment of the
 * page (Buat's carousel being ready), since nothing tells when that comes. */
const AUTO_FIRST_MS = 1200
const AUTO_POLL_MS = 1000
/** Below this width the card is as wide as the screen: beside the element, or a sheet when it doesn't fit there. */
const SHEET_WIDTH = 700
const GAP = 6
/** The largest element that gets the pulsing ring. */
const PULSE_MAX = 280
/** The phone callout's distance from the screen's sides (inset-x-2). */
const PHONE_INSET = 8

/**
 * The tours: Mimo points at one part of the screen at a time (data-tour="…" on the element), with a card saying
 * "Langkah 3 dari 12", Kembali and Lanjut. ?tur=<slug> starts that article's tour (the guide's "Mulai tur" and the
 * header's tour menu link to its page with it), TOUR_EVENT starts one on the open page, and the app tour and the
 * page tours (AUTO_TOURS) start once by themselves. A step whose element isn't on screen is left out of the count,
 * unless it has a picture or a fallback (Analitik and the Instagram status on a phone, which has no sidebar).
 */
export function ProductTour({ userId, instagramConnected }: { userId: string; instagramConnected: boolean }) {
  const locale = resolveLocale(useLocale())
  const t = useTranslations('guide.tour')
  const router = useRouter()
  const pathname = usePathname()
  const [steps, setSteps] = useState<TourStep[] | null>(null)
  /** The tour that runs or is about to (waiting for its elements), marked seen when it ends. */
  const running = useRef<string | null>(null)
  const [index, setIndex] = useState(0)
  const [rect, setRect] = useState<TourRect | null>(null)
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [cardSize, setCardSize] = useState({ width: 0, height: 0 })
  /** Where a phone's sheet sits: at the top when the highlighted element is stuck to the bottom of the screen. */
  const [side, setSide] = useState<'bottom' | 'top'>('bottom')
  /** The step's own element isn't there: its card says what it has for that (TourStep.otherwise). */
  const [missing, setMissing] = useState(false)
  const card = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  /** The step whose Lanjut button got focus. */
  const focused = useRef<TourStep | null>(null)
  const titleId = useId()
  const bodyId = useId()

  const requested = useSearchParams().get('tur')
  const keys = useRef<TourKeys | null>(null)
  /** This account's keys, its older device-wide ones moved over on first use; null without storage (private mode). */
  const storageKeys = useCallback(() => {
    try {
      keys.current ??= tourKeys(window.localStorage, userId)
    } catch { /* no storage */ }
    return keys.current
  }, [userId])
  const waiting = useRef(0)
  /** Closed since the page loaded: not started again by itself even when the storage kept nothing. */
  const closed = useRef(new Set<string>())
  /** The awaited elements (a carousel being made) that were on screen since the app was opened. */
  const witnessed = useRef(new Set<string>())
  /** The page the app tour ended on (tourPageKey): its own tours wait until another page was opened. */
  const held = useRef<string | null>(null)
  /** Whether a tour may no longer start by itself; true for all without storage (don't nag). */
  const isSeen = useCallback((slug: string) => {
    const keys = storageKeys()
    if (!keys || closed.current.has(slug)) return true
    return slug === APP_TOUR ? window.localStorage.getItem(keys.done) === '1' : seenPages(keys).includes(slug)
  }, [storageKeys])

  // `byItself`: it gives way to an owner who starts doing something while it still waits (typing a topic in Buat).
  const start = useCallback((slug: string, byItself = false) => {
    const tour = findTour(slug, locale)
    if (!tour) return
    // A tour whose page is a view (Buat's composer, /buat?baru=1: a phone shows only the list without it) opens that
    // view when the bare page is open, then waits for its elements like any page; an open post is left alone.
    const [path, query] = tour.page.split('?')
    const others = new URLSearchParams(window.location.search)
    others.delete('tur')
    if (query && window.location.pathname === path && others.size === 0) router.replace(tour.page, { scroll: false })
    window.clearTimeout(waiting.current)
    running.current = tour.slug
    const began = Date.now()
    let firstSeen: number | null = null
    // A step with a picture explains itself in the middle too: the tour doesn't wait for its element, it looks for it on its turn.
    // So does a step with a fallback (Analitik: no element on a phone); it points at the fallback, or explains in the middle.
    const waited = tour.steps.filter(waitsForTarget)
    const wanted = waited.length
    const attempt = () => {
      if (byItself && (occupied() || tourForNow([tour.slug], pageNow(witnessed.current)) === null)) {
        waiting.current = 0
        running.current = null
        return
      }
      const found = visibleTourSteps(tour.steps, onScreen)
      const shown = waited.map((step) => findTourTarget(step.target)).filter((element) => element !== null)
      const pointed = shown.length
      const now = Date.now()
      // The settling starts with the page's own elements: the menus around it are there at once, while the page
      // (Brand's form) may still be streaming in.
      if (shown.some((element) => element.closest('main'))) firstSeen ??= now
      if (waitForTargets(pointed, wanted, now - began, firstSeen === null ? null : now - firstSeen, TARGET_WAIT_MS)) {
        waiting.current = window.setTimeout(attempt, TARGET_POLL_MS)
        return
      }
      waiting.current = 0
      focused.current = null
      setIndex(0)
      // None of the page's elements is there (an empty state): the cards still explain, in the middle of the screen.
      setSteps(pointed === 0 && wanted > 0 ? centredTourSteps(tour.steps, onScreen) : found)
    }
    attempt()
  }, [locale, router])

  /** A tour still waiting for its elements is dropped: its page was left, or this component goes. */
  const dropWaiting = useCallback(() => {
    if (waiting.current === 0) return
    window.clearTimeout(waiting.current)
    waiting.current = 0
    running.current = null
  }, [])

  const finish = useCallback(() => {
    const keys = storageKeys()
    try {
      if (keys) {
        window.localStorage.setItem(keys.done, '1')
        const seen = seenPages(keys)
        if (running.current && !seen.includes(running.current)) window.localStorage.setItem(keys.pages, JSON.stringify([...seen, running.current]))
      }
    } catch { /* private mode: it may show again */ }
    if (running.current) closed.current.add(running.current)
    if (running.current === APP_TOUR) held.current = openPage()
    running.current = null
    setSteps(null)
    setRect(null)
  }, [storageKeys])

  // Skipped or closed: the other tours it covers (skippedWith) don't start by themselves either (the menu and Panduan still start each one).
  const skip = useCallback(() => {
    const keys = storageKeys()
    try {
      if (keys) window.localStorage.setItem(keys.pages, JSON.stringify([...new Set([...seenPages(keys), ...skippedWith(running.current)])]))
    } catch { /* private mode: it may show again */ }
    finish()
  }, [finish, storageKeys])

  // The app tour done to its end: without Instagram connected, on to connecting it (Pengaturan's Hubungkan button).
  // No page tour follows at once (held): two in a row is too much to take in.
  const complete = useCallback(() => {
    const ended = running.current
    finish()
    if (ended !== APP_TOUR) return
    const connect = instagramConnected ? null : tourHref(APP_TOUR_NEXT)
    if (connect) router.push(connect, { scroll: false })
  }, [finish, instagramConnected, router])

  // ?tur=<slug>: start it and drop the parameter, so a reload doesn't start it again.
  useEffect(() => {
    if (!requested) return
    const params = new URLSearchParams(window.location.search)
    params.delete('tur')
    const query = params.toString()
    router.replace(`${pathname}${query ? `?${query}` : ''}${window.location.hash}`, { scroll: false })
    start(requested)
  }, [requested, pathname, router, start])

  // By themselves, each once: the app tour on a first visit, then each page's own tours when their moment is there.
  useEffect(() => {
    let timer = 0
    const release = () => { if (held.current !== openPage()) held.current = null }
    const look = () => {
      release()
      // The video editor has no menu to point at: the app tour waits for the next page.
      const app = !isSeen(APP_TOUR) && !/^\/video\/./.test(pathname)
      const pending = pendingTours(pathname, isSeen)
      if (!app && pending.length === 0) return
      for (const target of awaited(pending)) if (onScreen(target)) witnessed.current.add(target)
      if (running.current === null && !occupied() && !new URLSearchParams(window.location.search).has('tur')) {
        const next = app ? APP_TOUR : held.current === null ? tourForNow(pending, pageNow(witnessed.current)) : null
        if (next) start(next, true)
      }
      timer = window.setTimeout(look, AUTO_POLL_MS)
    }
    release()
    timer = window.setTimeout(look, AUTO_FIRST_MS)
    return () => {
      window.clearTimeout(timer)
      dropWaiting()
    }
  }, [pathname, start, dropWaiting, isSeen])

  useEffect(() => {
    const onStart = (event: Event) => start((event as CustomEvent<string | undefined>).detail ?? APP_TOUR)
    window.addEventListener(TOUR_EVENT, onStart)
    return () => {
      window.removeEventListener(TOUR_EVENT, onStart)
      dropWaiting()
    }
  }, [start, dropWaiting])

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
      const column = scroller(element)
      const height = card.current?.offsetHeight ?? 0
      // Under the column's own top edge (the page header stays put above it).
      const top = (column?.getBoundingClientRect().top ?? 0) + 12
      if (window.innerWidth >= SHEET_WIDTH) {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        const behavior = smooth && !reduce ? 'smooth' : 'instant'
        const box = element.getBoundingClientRect()
        const width = card.current?.offsetWidth ?? 0
        // Room beside it (a sidebar menu): centred, the card at its side. Otherwise the card goes below it, so the
        // element scrolls up far enough to leave the card that room.
        if (height === 0 || box.right + 18 + width <= window.innerWidth - 16 || box.left - 18 - width >= 16) {
          // Taller than its column (a long caption): from its first line.
          const block = column && box.height > column.clientHeight ? 'start' : 'center'
          element.scrollIntoView({ block, inline: 'nearest', behavior })
        } else column?.scrollBy({ top: scrollIntoBand(box, { top, bottom: window.innerHeight - height - 34 }), behavior })
        return
      }
      // At once, so where it lands can be measured: into its scrolling column first, then beside the sheet.
      element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      const frame = column?.getBoundingClientRect()
      const edges = { top: frame?.top ?? 0, bottom: frame?.bottom ?? window.innerHeight }
      const before = element.getBoundingClientRect().top
      const place = phoneSheet(element.getBoundingClientRect(), {
        ...edges,
        scrollTop: column?.scrollTop ?? 0,
        maxScroll: column ? column.scrollHeight - column.clientHeight : 0,
      }, window.innerHeight, height)
      column?.scrollBy({ top: place.by, behavior: 'instant' })
      // A sticky element (Brand's save bar) stays put while its column scrolls: the sheet goes where it really is.
      const after = element.getBoundingClientRect()
      const moved = Math.abs(after.top - (before - place.by)) < 2
      setSide(moved ? place.side : phoneSheet(after, { ...edges, scrollTop: 0, maxScroll: 0 }, window.innerHeight, height).side)
    }
    const point = () => {
      const target = findTourTarget(step.target)
      setMissing(step.target !== '' && target === null)
      element = target ?? findTourTarget(step.fallback ?? '')
      align(true)
      layout.disconnect()
      observed = false
      for (let node = element; node && node !== document.body; node = node.parentElement) layout.observe(node)
      measure()
    }
    const measure = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        setViewport((size) => (size.width === window.innerWidth && size.height === window.innerHeight ? size : { width: window.innerWidth, height: window.innerHeight }))
        const box = element && shownBox(element)
        setRect((old) => (box && old && old.top === box.top && old.left === box.left && old.width === box.width && old.height === box.height
          ? old : box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null))
      })
    }
    const reveal = step.target && step.reveal && !findTourTarget(step.target) ? findTourTarget(step.reveal) : null
    if (reveal) {
      reveal.click()
      revealing = window.setTimeout(point, 80)
    } else point()
    // Not there yet, or replaced while the page streams in (Boost FYP's tabs): pointed at once it is.
    const looking = window.setInterval(() => {
      const target = findTourTarget(step.target)
      if (target && target !== element) point()
      // The template choice leaves when the saved Desain AI arrives after the server's default.
      setSteps((all) => all && remainingTourSteps(all, step, onScreen))
    }, TARGET_POLL_MS)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.clearTimeout(revealing)
      window.clearInterval(looking)
      cancelAnimationFrame(frame)
      layout.disconnect()
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [step])

  // Esc closes the tour wherever focus is (a click on the dimmed page takes it off the card).
  useEffect(() => {
    if (!steps) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') skip() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [steps, skip])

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

  // Once per step, after the card is placed: a hidden button can't take focus, and it stays hidden for a moment after
  // the card was measured (with reduced motion through the global transition rule), so it is tried until it has it.
  useEffect(() => {
    const button = primary.current
    if (!step || focused.current === step || !button) return
    let frame = 0
    const focus = () => {
      button.focus({ preventScroll: true })
      if (document.activeElement === button) focused.current = step
      else frame = requestAnimationFrame(focus)
    }
    focus()
    return () => cancelAnimationFrame(frame)
  }, [step, cardSize, viewport])

  // The page under the tour steps aside for it: its own callout stays closed (tour-events.ts).
  const showing = step ? step.target ?? '' : null
  useEffect(() => tellTourStep(showing), [showing])
  useEffect(() => () => tellTourStep(null), [])

  if (!steps || !step) return null
  const sheet = viewport.width > 0 && viewport.width < SHEET_WIDTH
  const { title, body } = (missing && step.otherwise) || step
  const image = guideImage(step.image, locale)
  const video = tourVideo(step.video, locale)
  const still = video !== null && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  // A phone's sheet stays compact: what it leaves beside it is the room for the highlighted element.
  const pictureClass = `block w-full rounded-xl border border-hairline bg-zinc-50 object-contain ${sheet ? 'mt-2 max-h-[22dvh]' : 'mt-3 max-h-[min(240px,32dvh)]'}`
  const last = index === steps.length - 1
  const single = steps.length === 1
  const next = () => (last ? complete() : setIndex(index + 1))
  const back = () => setIndex(Math.max(0, index - 1))
  const hole = rect && tourHole(rect, GAP, viewport.width)
  const place = !sheet ? tourPlacement(hole, cardSize, viewport) : null
  const beside = sheet ? phoneCallout(hole, side, cardSize.height, viewport.height) : null
  const cardStyle: CSSProperties = beside !== null ? { top: beside } : sheet ? {} : place ? { top: place.top, left: place.left } : { visibility: 'hidden' }
  const top = sheet && side === 'top'
  const beak = beside !== null ? tourBeak(hole, { top: beside, left: PHONE_INSET, width: viewport.width - 2 * PHONE_INSET, height: cardSize.height })
    : place && tourBeak(hole, { ...place, ...cardSize })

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
          // A phone's page and card move at once, so its spotlight does too: gliding, it would light the wrong spot for a moment.
          className={`pointer-events-none absolute rounded-[14px] ${sheet ? '' : 'transition-all duration-[350ms] ease-out motion-reduce:transition-none'}`}
          style={{ ...hole, boxShadow: '0 0 0 3px #fff, 0 0 0 9px rgb(233 229 255 / 0.85), 0 0 0 9999px rgb(23 24 39 / 0.58)' }}
        >
          {/* Only around a small element: it doubles in size, across the whole screen for a large one. */}
          {Math.max(hole.width, hole.height) <= PULSE_MAX && <span className="absolute -inset-[9px] animate-ping rounded-[20px] border-2 border-lavender opacity-60 [animation-duration:1.6s] motion-reduce:hidden" />}
        </div>
      )}
      {beak && (
        <span key={`${index}-${side}`} aria-hidden="true" style={beak}
          className={`animate-modal-in pointer-events-none absolute z-10 -mt-[7px] -ml-[7px] size-3.5 before:absolute before:inset-0 before:rotate-45 before:rounded-[2px] before:bg-white ${sheet ? '' : '[animation-delay:300ms] [animation-fill-mode:backwards]'}`} />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        style={cardStyle}
        // The phone's callout and sheets keep one text width, so the callout is never taller than the sheet it was measured as.
        className={beside !== null
          ? 'animate-modal-in absolute inset-x-2 rounded-[20px] bg-white px-4 py-4 text-ink shadow-[0_18px_40px_-16px_rgb(20_21_31/0.5)]'
          : top
          ? 'animate-modal-in absolute inset-x-0 top-0 max-h-[85dvh] overflow-y-auto rounded-b-3xl bg-white px-6 pt-[calc(1rem+env(safe-area-inset-top))] pb-5 text-ink shadow-[0_18px_40px_-20px_rgb(20_21_31/0.45)]'
          : sheet
          ? 'animate-modal-in absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-white px-6 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] text-ink shadow-[0_-18px_40px_-20px_rgb(20_21_31/0.45)]'
          : `animate-modal-in absolute max-h-[calc(100dvh-32px)] ${video || image ? 'w-[min(460px,calc(100vw-32px))]' : 'w-[min(368px,calc(100vw-32px))]'} overflow-y-auto rounded-[22px] bg-white px-6 pt-5 pb-5 text-ink shadow-[0_24px_60px_-12px_rgb(20_21_31/0.4)] transition-[top,left] duration-[350ms] ease-out motion-reduce:transition-none`}
      >
        {sheet && !top && beside === null && <span aria-hidden="true" className="mx-auto mb-3 block h-1 w-10 rounded-full bg-zinc-200" />}
        <div className="flex items-center gap-3">
          <MimoMascot size={sheet ? 32 : 40} mood="smile" still />
          {/* A one-card tour (a single control explained) has no count and no progress to show. */}
          <p className="flex-1 text-xs font-semibold tracking-[0.12em] text-accent uppercase">{single ? '' : t('stepOf', { current: index + 1, total: steps.length })}</p>
          <button type="button" onClick={skip} aria-label={t('close')}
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
        <h2 id={titleId} className={`font-display leading-snug font-extrabold tracking-[-0.02em] ${sheet ? 'mt-2 text-lg' : image || video ? 'mt-3 text-[22px]' : 'mt-3 text-xl'}`}>{title}</h2>
        <p id={bodyId} className={`mt-1.5 text-ink-muted ${sheet ? 'text-[14.5px] leading-normal' : 'text-[15.5px] leading-relaxed'}`}>
          {inlineParts(body).map((part, i) => (part.bold ? <strong key={i} className="font-semibold text-ink">{part.text}</strong> : <span key={i}>{part.text}</span>))}
        </p>
        {!single && <div aria-hidden="true" className={`flex gap-1 ${sheet ? 'mt-3' : 'mt-4'}`}>
          {steps.map((_, i) => <span key={i} className={`h-[5px] flex-1 rounded-full ${i <= index ? 'bg-accent' : 'bg-zinc-200'}`} />)}
        </div>}
        <div className={`flex items-center gap-2 ${sheet ? 'mt-3' : 'mt-4'}`}>
          {!sheet && !last && (
            <button type="button" onClick={skip} className="mr-auto text-sm text-ink-muted underline underline-offset-4 hover:text-ink">{t('skip')}</button>
          )}
          {index > 0 && <button type="button" onClick={back}
            className={`${sheet ? 'flex-1' : last ? 'ml-auto' : ''} inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-hairline bg-white px-4 text-sm font-semibold text-ink hover:bg-zinc-50`}>
            <ArrowLeft size={16} aria-hidden="true" /> {t('back')}
          </button>}
          <button ref={primary} type="button" onClick={next}
            className={`${sheet ? 'flex-[1.4]' : ''} inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}>
            {last ? <>{t(single ? 'gotIt' : 'done')} <Check size={16} aria-hidden="true" /></> : <>{t('next')} <ArrowRight size={16} aria-hidden="true" /></>}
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

/** The part of the element its scrolling column shows, so the spotlight never runs over the header or the composer. */
function shownBox(element: HTMLElement) {
  const { top, left, width, height, bottom } = element.getBoundingClientRect()
  const column = scroller(element)?.getBoundingClientRect()
  const from = column ? Math.max(top, column.top) : top
  const to = column ? Math.min(bottom, column.bottom) : bottom
  return to > from ? { top: from, left, width, height: to - from } : { top, left, width, height }
}

/** How much of the element shows: on a phone, beside the sheet (above it, or below it at the top). */
function seenShare(element: HTMLElement, sheet: HTMLElement | null): number {
  const box = element.getBoundingClientRect()
  const height = window.innerWidth < SHEET_WIDTH ? sheet?.offsetHeight ?? 0 : 0
  return Math.max(visibleShare(box, { top: 0, bottom: window.innerHeight - height }), visibleShare(box, { top: height, bottom: window.innerHeight }))
}

const onScreen = (target: string) => findTourTarget(target) !== null

/** Whether the field in this element has text. */
const filled = (target: string) => Boolean(findTourTarget(target)?.querySelector<HTMLInputElement | HTMLTextAreaElement>('textarea, input')?.value.trim())

const pageNow = (shown: ReadonlySet<string>): TourPage => ({ search: window.location.search, onScreen, shown, filled })
const openPage = () => tourPageKey(window.location.pathname, window.location.search)

/** The owner is in the middle of something: typing, or in a window over the page. No tour starts over that. */
function occupied(): boolean {
  const field = document.activeElement
  // An empty field can just have been focused by the page.
  if (field instanceof HTMLElement && (field.isContentEditable ? field.textContent : field.matches('input, textarea') && (field as HTMLInputElement).value)) return true
  return [...document.querySelectorAll('dialog[open], [role="dialog"]')].some((element) => element.getClientRects().length > 0)
}

function trapFocus(event: React.KeyboardEvent, root: HTMLElement | null) {
  const items = root ? [...root.querySelectorAll<HTMLElement>('button:not([disabled])')] : []
  if (items.length === 0) return
  const first = items[0]
  const lastItem = items[items.length - 1]
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); lastItem.focus() }
  else if (!event.shiftKey && document.activeElement === lastItem) { event.preventDefault(); first.focus() }
}
