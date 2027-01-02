'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { PiArrowRight, PiCompass, PiPlayFill } from 'react-icons/pi'
import { findTourTarget } from '@/lib/tour-target'
import { APP_TOUR, TOUR_EVENT, type TourMenuItem } from '@/lib/tours'

const ROW = 'flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-2 text-sm text-ink transition-colors hover:bg-lavender/60 focus-visible:outline-2 focus-visible:outline-accent'

/** The header's tour button (top right): every tutorial's tour, each opening its page with Mimo pointing the way. */
export function TourMenu({ tours }: { tours: TourMenuItem[] }) {
  const t = useTranslations('guide.tourMenu')
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  return (
    // On a phone the button sits left of the middle, so the menu hangs from the header (relative) and spans the screen.
    <div ref={root} className="md:relative">
      <button
        type="button"
        aria-label={t('button')}
        title={t('button')}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-tour="tur"
        onClick={() => setOpen(!open)}
        className={`inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 ${
          open ? 'bg-accent-soft text-accent-deep' : 'text-ink-muted hover:bg-zinc-100 hover:text-ink'
        }`}
      >
        <PiCompass size={20} aria-hidden="true" />
      </button>
      {open && (
        <section
          role="dialog"
          aria-label={t('title')}
          className="absolute inset-x-3 top-full z-30 mt-2 md:left-auto md:right-0 md:w-88 animate-modal-in overflow-hidden rounded-2xl border border-hairline bg-paper shadow-[0_16px_40px_rgba(23,24,39,0.14)]"
        >
          <div className="px-4 pt-4 pb-2">
            <h2 className="text-[15px] font-semibold text-ink">{t('title')}</h2>
            <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{t('hint')}</p>
          </div>
          <ul className="max-h-[min(26rem,60dvh)] overflow-y-auto px-2 pb-2">
            {tours.filter((tour) => !tour.needs || findTourTarget(tour.needs)).map((tour) => {
              const label = (
                <>
                  <span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-lavender text-accent-deep">
                    <PiPlayFill size={11} />
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">{tour.slug === APP_TOUR ? t('app') : tour.title}</span>
                </>
              )
              return (
                <li key={tour.slug}>
                  {tour.needs ? (
                    // What the tour is about is open (a finished carousel): start here. A link would leave it, as
                    // Buat follows every link itself.
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false)
                        window.dispatchEvent(new CustomEvent(TOUR_EVENT, { detail: tour.slug }))
                      }}
                      className={`${ROW} w-full cursor-pointer text-left`}
                    >
                      {label}
                    </button>
                  ) : (
                    <Link href={tour.href} onClick={() => setOpen(false)} className={ROW}>{label}</Link>
                  )}
                </li>
              )
            })}
          </ul>
          <Link href="/panduan" onClick={() => setOpen(false)} className="flex min-h-11 items-center justify-between gap-2 border-t border-hairline px-4 py-2.5 text-sm font-medium text-accent-deep hover:bg-lavender/40">
            {t('all')}
            <PiArrowRight size={15} aria-hidden="true" />
          </Link>
        </section>
      )}
    </div>
  )
}
