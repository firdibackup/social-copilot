'use client'

import { ArrowRight, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { guidedThisVisit, noteGuide, tourKeys } from '@/lib/tour'
import { TutorialVideo } from './tutorial-video'

const seenKey = (userId: string) => `carousely:video-sambutan:${userId}`

/**
 * The tutorial video once per account and device, for whoever is new: the app tour has not been finished or closed
 * yet. It opens before a tour starts by itself; the tours then wait for the next visit (guidedThisVisit).
 */
export function WelcomeVideo({ userId }: { userId: string }) {
  const t = useTranslations('common.welcomeVideo')
  const dialogRef = useRef<HTMLDialogElement>(null)
  // A closed dialog only hides the player: it goes away so a video still playing stops.
  const [closed, setClosed] = useState(false)

  useEffect(() => {
    try {
      const storage = window.localStorage
      if (storage.getItem(seenKey(userId)) || storage.getItem(tourKeys(storage, userId).done) === '1') return
      // A tour asked for by link goes first; the video waits for the next visit.
      if (new URLSearchParams(window.location.search).has('tur')) return
      // One guide a visit: a tour that came first leaves the video for the next one, and the tours wait after the video.
      if (guidedThisVisit(storage, userId, Date.now())) return
      storage.setItem(seenKey(userId), '1')
      noteGuide(storage, userId, Date.now())
    } catch {
      return
    }
    dialogRef.current?.showModal()
  }, [userId])

  const close = () => dialogRef.current?.close()

  return (
    // Closed, the dialog isn't drawn, so the video's still (loading="lazy") is fetched only once it opens.
    <dialog ref={dialogRef} onClose={() => setClosed(true)} aria-labelledby="welcome-video-title"
      className="m-auto w-[min(40rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.4)] backdrop:backdrop-blur-[2px]">
      <div className="relative p-5">
        <button type="button" onClick={close} aria-label={t('close')}
          className="absolute top-3 right-3 rounded-full p-1.5 text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
          <X size={18} aria-hidden="true" />
        </button>
        <h2 id="welcome-video-title" className="pr-8 text-lg font-semibold text-ink">{t('title')}</h2>
        <p className="mt-1 text-sm leading-relaxed text-ink-muted">{t('body')}</p>
        {!closed && <TutorialVideo className="mt-4 rounded-xl" />}
        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={close} className="min-h-11 rounded-lg px-4 text-sm font-medium text-ink-muted hover:bg-zinc-100 hover:text-ink">
            {t('later')}
          </button>
          <Link href="/panduan" onClick={close}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-deep">
            {t('guide')}
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </dialog>
  )
}
