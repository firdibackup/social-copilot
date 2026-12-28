'use client'

import { PiCalendarCheck, PiCaretDown, PiPlus, PiStack, PiX } from 'react-icons/pi'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, useTransition } from 'react'
import { MediaImage } from '@/components/media-image'
import { Notice } from '@/components/notice'
import { isTrialLimit, showUpgradeDialog } from '@/components/upgrade-dialog'
import { PlatformBadge } from '@/components/platform-badge'
import { SlotEditor } from '@/components/slot-editor'
import type { PostingSlot } from '@/lib/schedule-slots'
import { fillSlotAction } from './actions'

/** A chip asks the page's one picker to open; the drafts list is sent to the page once, not per chip. */
const PICK_EVENT = 'kalender:pilih-slot'
const DIALOG =
  'm-auto w-[min(40rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]'
const CLOSE = 'rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900'

/** An empty slot as Kalender shows it. */
export interface OpenSlot {
  /** WIB `datetime-local` value, also what Buat takes as `?slot=`. */
  value: string
  /** e.g. "Kamis, 22 Oktober". */
  day: string
  /** e.g. "19.00". */
  time: string
}

/** A finished draft Pilih can put in a slot. */
export interface DraftCard {
  id: string
  label: string
  subtitle: string
  coverUrl: string | null
  slideCount: number
  reel: boolean
  instagram: boolean
  threads: boolean
}

const buatHref = (slot: OpenSlot) => `/buat?baru=1&slot=${encodeURIComponent(slot.value)}`

/** "Slot 19.00": a click opens it into Buat (a new post for this slot) and Pilih (a finished draft). */
export function SlotChip({ slot }: { slot: OpenSlot }) {
  const t = useTranslations('calendar.slots')
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('emptyLabel', { day: slot.day, time: slot.time })}
        className="block w-full truncate rounded-md border border-dashed border-zinc-300 px-1.5 py-0.5 text-left text-xs text-zinc-500 transition-colors hover:border-accent hover:text-accent"
      >
        {t('time', { time: slot.time })}
      </button>
    )
  }
  return (
    <div ref={box} className="flex gap-1 animate-fade-in">
      <Link
        href={buatHref(slot)}
        className="btn-signature inline-flex min-w-0 flex-1 items-center justify-center gap-0.5 rounded-md px-1 py-0.5 text-xs font-semibold"
      >
        <PiPlus size={12} aria-hidden="true" />
        {t('create')}
      </Link>
      <button
        type="button"
        autoFocus
        onClick={() => {
          setOpen(false)
          window.dispatchEvent(new CustomEvent<OpenSlot>(PICK_EVENT, { detail: slot }))
        }}
        className="inline-flex min-w-0 flex-1 items-center justify-center gap-0.5 rounded-md border border-zinc-200 bg-white px-1 py-0.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
      >
        <PiCaretDown size={12} aria-hidden="true" />
        {t('choose')}
      </button>
    </div>
  )
}

/** Pilih: the page's finished drafts as cards; a click puts that post in the slot. */
export function SlotPicker({ drafts }: { drafts: DraftCard[] }) {
  const t = useTranslations('calendar.slots')
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [slot, setSlot] = useState<OpenSlot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [picking, setPicking] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    const open = (event: Event) => {
      setSlot((event as CustomEvent<OpenSlot>).detail)
      setError(null)
      dialog.current?.showModal()
    }
    window.addEventListener(PICK_EVENT, open)
    return () => window.removeEventListener(PICK_EVENT, open)
  }, [])

  function pick(postId: string) {
    if (!slot) return
    setPicking(postId)
    setError(null)
    startTransition(async () => {
      const failure = await fillSlotAction(postId, slot.value).catch(() => t('unreachable'))
      setPicking(null)
      if (isTrialLimit(failure)) {
        // The free plan's automatic posts are used up: the paywall, in place of this dialog.
        dialog.current?.close()
        void showUpgradeDialog((href) => router.push(href), 'publish')
      } else if (failure) setError(failure)
      else dialog.current?.close()
    })
  }

  return (
    <dialog ref={dialog} aria-labelledby="pilih-judul" className={DIALOG}>
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="pilih-judul" className="text-lg font-semibold text-ink">
              {slot?.day}
            </h2>
            <p className="text-sm text-ink-muted">{t('description', { time: slot?.time ?? '' })}</p>
          </div>
          <button type="button" aria-label={t('close')} onClick={() => dialog.current?.close()} className={CLOSE}>
            <PiX size={18} aria-hidden="true" />
          </button>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        {drafts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-ink-muted">
            <p>{t('empty')}</p>
            {slot && (
              <Link href={buatHref(slot)} className="mt-2 inline-block font-medium text-ink underline">
                {t('createForSlot')}
              </Link>
            )}
          </div>
        ) : (
          <ul className="grid max-h-[60vh] gap-2 overflow-y-auto sm:grid-cols-2">
            {drafts.map((draft) => (
              <li key={draft.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => pick(draft.id)}
                  className="flex w-full items-start gap-3 rounded-xl border border-hairline bg-white p-3 text-left transition-colors hover:border-accent disabled:opacity-60"
                >
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-sm font-semibold text-ink">{draft.label}</span>
                    {draft.subtitle && (
                      <span className="mt-0.5 line-clamp-2 block text-xs text-ink-muted">{draft.subtitle}</span>
                    )}
                    <span className="mt-2 flex items-center gap-1.5 text-xs text-ink-muted">
                      <PiStack size={12} aria-hidden="true" />
                      {picking === draft.id ? t('scheduling') : draft.reel ? `Reels · ${slot?.time ?? ''}` : t('slides', { count: draft.slideCount, time: slot?.time ?? '' })}
                      <PlatformBadge instagram={draft.instagram} threads={draft.threads} />
                    </span>
                  </span>
                  {draft.coverUrl ? (
                    <MediaImage src={draft.coverUrl} className="size-14 shrink-0 rounded-lg bg-zinc-100 object-cover" />
                  ) : (
                    <span className="size-14 shrink-0 rounded-lg bg-zinc-100" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  )
}

/** The header's Slot posting button: the slot table in a dialog. */
export function SlotsButton({ slots, isDefault }: { slots: PostingSlot[]; isDefault: boolean }) {
  const t = useTranslations('calendar.slots')
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button
        data-tour="kalender-slot"
        type="button"
        onClick={() => dialog.current?.showModal()}
        className="inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[10px] border border-zinc-200 bg-white px-3 text-sm font-medium whitespace-nowrap text-zinc-800 transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50"
      >
        <PiCalendarCheck size={17} aria-hidden="true" />
        {t('title')}
      </button>
      <dialog ref={dialog} aria-labelledby="slot-judul" className={DIALOG}>
        <div className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 id="slot-judul" className="text-lg font-semibold text-ink">
              {t('title')}
            </h2>
            <button type="button" aria-label={t('close')} onClick={() => dialog.current?.close()} className={CLOSE}>
              <PiX size={18} aria-hidden="true" />
            </button>
          </div>
          <SlotEditor initialSlots={slots} isDefault={isDefault} />
        </div>
      </dialog>
    </>
  )
}
