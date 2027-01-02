'use client'

import { CircleHelp } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { onTourStep, tourOnShow } from '@/lib/tour-events'
import { readStored, subscribe, writeStored } from './design-panel'
import { SheetDialog } from './sheet-dialog'

/** The page has come to rest on Slide 1 by then (first-slide.ts). */
const SETTLE_MS = 900
const seenKey = (scope: string) => `carousely:foto-slide:${scope}`

/**
 * The one explanation of the photo row, under Slide 1: once per account, after the slides are there, and never beside
 * a tour or another explanation (`held`). Gone once it is read, or once a photo was opened.
 */
export function usePhotoCallout(scope: string, ready: boolean, held: boolean): (() => void) | null {
  const seen = useSyncExternalStore(subscribe, () => readStored(seenKey(scope)), () => '1')
  const touring = useSyncExternalStore(onTourStep, tourOnShow, () => true)
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => setSettled(true), SETTLE_MS)
    return () => {
      clearTimeout(timer)
      setSettled(false)
    }
  }, [ready])
  return settled && ready && !seen && !touring && !held ? () => writeStored(seenKey(scope), '1') : null
}

/** "Klik" beside a mouse, "Ketuk" on a phone. */
const ByPointer = ({ mouse, touch }: { mouse: string; touch: string }) => (
  <>
    <span className="[@media(hover:none)]:hidden">{mouse}</span>
    <span className="hidden [@media(hover:none)]:inline">{touch}</span>
  </>
)

/** `ai`: Slide 1 has no photo, so it says how to add one. */
export function PhotoCallout({ ai, onClose }: { ai: boolean; onClose: () => void }) {
  const t = useTranslations('editor.slidePhotos.callout')
  return (
    <div role="note" className="relative mt-3 flex items-center gap-3 rounded-xl bg-accent-soft py-2 pr-2 pl-3.5 text-[13px] leading-5 text-ink before:absolute before:-top-1.5 before:left-6 before:size-3 before:rotate-45 before:bg-accent-soft">
      <p className="min-w-0 flex-1 text-pretty">
        {ai ? <ByPointer mouse={t('ai')} touch={t('aiTouch')} /> : <ByPointer mouse={t('photo')} touch={t('photoTouch')} />}
      </p>
      <button type="button" onClick={onClose} className="inline-flex min-h-11 shrink-0 items-center rounded-full bg-white px-4 font-semibold text-accent-deep transition-colors hover:bg-zinc-50 md:min-h-9">{t('ok')}</button>
    </div>
  )
}

/** The "?" beside the design of all slides: the same explanation, whenever it is wanted again. */
export function PhotoHelp() {
  const t = useTranslations('editor.slidePhotos')
  const [open, setOpen] = useState(false)
  // The page is kept alive when it is left; a dialog still open there would block the next one.
  useLayoutEffect(() => () => setOpen(false), [])
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('help.button')} title={t('help.button')} aria-haspopup="dialog"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
        <CircleHelp size={18} aria-hidden="true" />
      </button>
      <SheetDialog open={open} wide={false} title={t('help.title')} closeLabel={t('close')} onClose={() => setOpen(false)}>
        <ul className="space-y-2.5 text-sm leading-6 text-pretty text-ink">
          {[
            <ByPointer key="look" mouse={t('help.look')} touch={t('help.lookTouch')} />,
            <ByPointer key="add" mouse={t('help.add')} touch={t('help.addTouch')} />,
            t('help.leave'),
          ].map((line, index) => <li key={index} className="flex gap-2.5"><span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" /><span>{line}</span></li>)}
        </ul>
      </SheetDialog>
    </>
  )
}
