'use client'

import { ImagePlus, LoaderCircle, X } from 'lucide-react'
import { createTranslator, useLocale, useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import enMessages from '@/../messages/en/editor.json'
import idMessages from '@/../messages/id/editor.json'
import { MediaImage } from '@/components/media-image'
import type { Locale } from '@/i18n/locale-config'
import type { AttachmentRole } from '@/lib/attachment-options'
import { toReferenceJpeg } from '@/lib/image'
import { pastedImages, type PasteEvent } from '@/lib/paste'

const ATTACHMENT_MAX_EDGE = 1600

/** What the owner picked or pasted, as a JPEG data URL of at most 1600 px: sharp on a cover; as a reference the server makes it smaller. */
async function toAttachment(file: File, locale: Locale = 'id'): Promise<string> {
  const t = createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'composer' })

  const { blob } = await toReferenceJpeg(file, ATTACHMENT_MAX_EDGE)
  return toDataUrl(blob, t('message1'))
}

const toDataUrl = (blob: Blob, failure = 'unreadable') => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error ?? new Error(failure))
  reader.readAsDataURL(blob)
})

export interface ImageAttachment {
  image: string | null
  /** What the owner said it is for; null while they haven't. */
  role: AttachmentRole | null
  setRole: (role: AttachmentRole) => void
  reading: boolean
  error: string | null
  attach: (file: File | undefined) => Promise<void>
  /** Attaches the image in a paste; pasted text goes its own way. */
  paste: (event: PasteEvent) => void
  /** Brings back the image the last one took the place of; null when there was none, or the last one has its role. */
  undo: (() => void) | null
  /** The owner takes the image away; with one given it was sent, and goes only while it is still that one. */
  clear: (image?: string) => void
  clearError: () => void
}

interface KeptImage {
  /** Where the image that was kept earlier is read from, after a reload. */
  stored?: string | null
  role?: AttachmentRole | null
  /** The owner attached another image, took it away, or brought the earlier one back with what it was for. */
  onChange?: (image: string | null, role?: AttachmentRole | null) => void
  onRole?: (role: AttachmentRole) => void
}

/** The one image that can go along with a request to the AI. */
export function useImageAttachment(initial: string | null = null, { stored = null, role: keptRole = null, onChange, onRole }: KeptImage = {}): ImageAttachment {
  const t = useTranslations('editor.composer')
  const locale = useLocale()
  const [image, setImage] = useState(initial)
  const [role, setRole] = useState(keptRole)
  const [reading, setReading] = useState(initial === null && stored !== null)
  const [error, setError] = useState<string | null>(null)
  const [replaced, setReplaced] = useState<{ image: string; role: AttachmentRole | null } | null>(null)
  // What the owner does here wins over the stored image still on its way.
  const settled = useRef(initial !== null)
  const shown = useRef(initial)
  const show = (next: string | null) => {
    shown.current = next
    settled.current = true
    setImage(next)
    // Another picture is asked about again.
    setRole(null)
    setReplaced(null)
  }
  useEffect(() => {
    if (!stored || settled.current) return
    const stop = new AbortController()
    void (async () => {
      try {
        const response = await fetch(stored, { signal: stop.signal })
        const kept = response.ok ? await toDataUrl(await response.blob()) : null
        if (stop.signal.aborted) return
        if (!settled.current) {
          if (kept) {
            shown.current = kept
            setImage(kept)
          } else setError(t('message5'))
          settled.current = true
        }
      } catch {
        if (stop.signal.aborted) return
        if (!settled.current) setError(t('message5'))
      }
      setReading(false)
    })()
    return () => stop.abort()
  }, [stored, t])

  async function attach(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError(t('message4'))
      return
    }
    setReading(true)
    setError(null)
    try {
      const next = await toAttachment(file, locale)
      const before = shown.current
      // The same one again: what it is for stays said.
      if (next === before) return
      show(next)
      if (before) setReplaced({ image: before, role })
      onChange?.(next)
    } catch {
      setError(t('message5'))
    } finally {
      setReading(false)
    }
  }

  return {
    image,
    role,
    setRole: (next) => {
      setRole(next)
      setReplaced(null)
      onRole?.(next)
    },
    reading,
    error,
    attach,
    paste: (event) => {
      const images = pastedImages(event)
      if (!images) return
      event.preventDefault()
      if (images.length > 0) void attach(images[0])
      else setError(t('pasteLink'))
    },
    undo: replaced && (() => {
      setError(null)
      show(replaced.image)
      setRole(replaced.role)
      onChange?.(replaced.image, replaced.role)
    }),
    clear: (taken) => {
      setError(null)
      if (taken !== undefined && shown.current !== taken) return
      show(null)
      if (taken === undefined) onChange?.(null)
    },
    clearError: () => setError(null),
  }
}

/** `label` writes the words beside the icon; `short` is what a phone has room for. */
export function AttachImageButton({ attachment, disabled = false, label, short }: { attachment: ImageAttachment; disabled?: boolean; label?: string; short?: string }) {
  const t = useTranslations('editor.composer')
  const picker = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        type="button"
        onClick={() => picker.current?.click()}
        disabled={attachment.reading || disabled}
        aria-label={t('message9')}
        title={t('message10')}
        className={`flex shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink disabled:opacity-60 ${label ? 'min-h-11 gap-1.5 px-2 text-sm font-medium' : 'size-10 md:size-8'}`}
      >
        {attachment.reading ? (
          <LoaderCircle size={20} className="animate-spin" aria-hidden="true" />
        ) : (
          <ImagePlus size={20} strokeWidth={1.75} aria-hidden="true" />
        )}
        {label && <span className="hidden sm:inline">{label}</span>}
        {label && <span className="sm:hidden">{short ?? label}</span>}
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          void attachment.attach(event.target.files?.[0])
          event.target.value = ''
        }}
      />
    </>
  )
}

const LINK = '-my-3 inline-flex min-h-11 items-center font-semibold text-accent hover:underline'

/** The attached image with what happens to it, and the way to take it off again. */
export function AttachedImage({ attachment, note, onAsk }: { attachment: ImageAttachment; note: string; /** Opens the answered question of what it is for again. */ onAsk?: () => void }) {
  const t = useTranslations('editor.composer')
  if (!attachment.image) return null
  return (
    <div className="mb-2 flex items-center gap-2">
      <span className="relative shrink-0">
        <MediaImage src={attachment.image} alt={t('message6')} className="size-12 rounded-xl border border-hairline object-cover" />
        <button
          type="button"
          onClick={() => attachment.clear()}
          aria-label={t('message7')}
          className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-ink text-white after:absolute after:-inset-2"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </span>
      <span className="min-w-0 text-xs text-ink-muted">
        {attachment.undo ? (
          <span role="status">
            {t('replaced')}{' '}
            <button type="button" onClick={attachment.undo} className={LINK}>{t('undoReplace')}</button>
          </span>
        ) : <>{note}{onAsk && <>{' '}<button type="button" onClick={onAsk} className={LINK}>{t('askAgain')}</button></>}</>}
      </span>
    </div>
  )
}
