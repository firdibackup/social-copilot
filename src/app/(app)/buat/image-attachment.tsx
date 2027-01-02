'use client'

import { ImagePlus, LoaderCircle, X } from 'lucide-react'
import { createTranslator, useLocale, useTranslations } from 'next-intl'
import { useRef, useState, type ClipboardEvent } from 'react'
import enMessages from '@/../messages/en/editor.json'
import idMessages from '@/../messages/id/editor.json'
import { MediaImage } from '@/components/media-image'
import type { Locale } from '@/i18n/locale-config'
import { toReferenceJpeg } from '@/lib/image'

const ATTACHMENT_MAX_EDGE = 1600

/** What the owner picked or pasted, as a JPEG data URL of at most 1600 px: sharp on a cover; as a reference the server makes it smaller. */
async function toAttachment(file: File, locale: Locale = 'id'): Promise<string> {
  const t = createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'composer' })

  const { blob } = await toReferenceJpeg(file, ATTACHMENT_MAX_EDGE)
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error(t('message1')))
    reader.readAsDataURL(blob)
  })
}

export interface ImageAttachment {
  image: string | null
  reading: boolean
  error: string | null
  attach: (file: File | undefined) => Promise<void>
  /** Takes the image away; with one given, only while it is still that one. */
  clear: (image?: string) => void
  clearError: () => void
}

/** The one image that can go along with a request to the AI. */
export function useImageAttachment(initial: string | null = null): ImageAttachment {
  const t = useTranslations('editor.composer')
  const locale = useLocale()
  const [image, setImage] = useState(initial)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function attach(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError(t('message4'))
      return
    }
    setReading(true)
    setError(null)
    try {
      setImage(await toAttachment(file, locale))
    } catch {
      setError(t('message5'))
    } finally {
      setReading(false)
    }
  }

  return {
    image,
    reading,
    error,
    attach,
    clear: (taken) => {
      setImage((current) => (taken === undefined || current === taken ? null : current))
      setError(null)
    },
    clearError: () => setError(null),
  }
}

/**
 * The image in what was pasted. A screenshot comes as an image alone and a copied file with its name as text; text
 * copied from a document can carry a picture of itself, and stays text.
 */
export function pastedImage(event: ClipboardEvent): File | null {
  const image = Array.from(event.clipboardData.files).find((file) => file.type.startsWith('image/'))
  if (!image) return null
  const pasted = event.clipboardData.getData('text/plain')
  return pasted && pasted !== image.name ? null : image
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
        <MediaImage src={attachment.image} alt={t('message6')} className="size-14 rounded-lg border border-hairline object-cover" />
        <button
          type="button"
          onClick={() => attachment.clear()}
          aria-label={t('message7')}
          className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-ink text-white"
        >
          <X size={12} aria-hidden="true" />
        </button>
      </span>
      <span className="text-xs text-ink-muted">{note}</span>
    </div>
  )
}
