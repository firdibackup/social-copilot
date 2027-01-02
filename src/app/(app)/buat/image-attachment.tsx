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
  /** The owner takes the image away; with one given it was sent, and goes only while it is still that one. */
  clear: (image?: string) => void
  clearError: () => void
}

interface KeptImage {
  /** Where the image that was kept earlier is read from, after a reload. */
  stored?: string | null
  role?: AttachmentRole | null
  /** The owner attached another image, or took it away. */
  onChange?: (image: string | null) => void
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
  // What the owner does here wins over the stored image still on its way.
  const settled = useRef(initial !== null)
  const shown = useRef(initial)
  const show = (next: string | null) => {
    shown.current = next
    settled.current = true
    setImage(next)
    // Another picture is asked about again.
    setRole(null)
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
      show(next)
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
      onRole?.(next)
    },
    reading,
    error,
    attach,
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

/** The attached image with what happens to it, and the way to take it off again. */
export function AttachedImage({ attachment, note }: { attachment: ImageAttachment; note: string }) {
  const t = useTranslations('editor.composer')
  if (!attachment.image) return null
  return (
    <div className="mb-2 flex items-center gap-2">
      <span className="relative shrink-0">
        <MediaImage src={attachment.image} alt={t('message6')} className="size-16 rounded-xl border border-hairline object-cover" />
        <button
          type="button"
          onClick={() => attachment.clear()}
          aria-label={t('message7')}
          className="absolute -top-1.5 -right-1.5 flex size-6 items-center justify-center rounded-full bg-ink text-white after:absolute after:-inset-2"
        >
          <X size={14} aria-hidden="true" />
        </button>
      </span>
      <span className="text-xs text-ink-muted">{note}</span>
    </div>
  )
}
