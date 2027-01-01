'use client'

import { LoaderCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import { CancelGenerationButton } from '@/components/cancel-generation-button'
import { AttachedImage, AttachImageButton, type ImageAttachment } from './image-attachment'

interface CreateBarProps {
  /** The look of the slides, behind one button. */
  design: ReactNode
  /** The chat's button, where the chat isn't beside the slides. */
  mimo: ReactNode
  picture: ImageAttachment
  photoNote?: string
  /** What this look does with the picture instructions. */
  hint?: string
  /** What making the carousel costs, on the button. */
  label: string
  /** Why it can't be made right now. */
  blocked: string | null
  busyLabel: string | null
  /** Mimo is changing the slides. */
  waiting: boolean
  onCancel?: () => void
  cancelling: boolean
  onCreate: () => void
}

/** Under the slides: everything that is left to choose before they are drawn. */
export function CreateBar({ design, mimo, picture, photoNote, hint, label, blocked, busyLabel, waiting, onCancel, cancelling, onCreate }: CreateBarProps) {
  const t = useTranslations('editor.composer')
  const problem = picture.error ?? blocked
  return (
    <div className="shrink-0 border-t border-hairline bg-white px-4 pt-3 pb-3 md:px-8 md:pb-4">
      <div className="mx-auto max-w-[680px]">
        <AttachedImage attachment={picture} note={photoNote ?? t('message8')} />
        {problem && !busyLabel && <p role="alert" className="mb-2 text-xs text-red-700">{problem}</p>}
        {hint && !busyLabel && <p className="mb-2 text-xs text-ink-muted">{hint}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {mimo}
          {design}
          <AttachImageButton attachment={picture} disabled={busyLabel !== null} />
          {busyLabel && <span role="status" className="min-w-0 flex-1 truncate text-xs text-ink-muted">{busyLabel}</span>}
          {busyLabel && onCancel ? <CancelGenerationButton onClick={onCancel} pending={cancelling} /> : (
            <button
              data-tour="tombol-buat"
              type="button"
              onClick={onCreate}
              disabled={problem !== null || busyLabel !== null || waiting || picture.reading}
              className="ml-auto inline-flex min-h-11 grow items-center justify-center gap-1.5 rounded-full bg-accent px-5 py-1 text-center text-sm font-semibold text-white transition-colors hover:bg-accent-deep disabled:bg-zinc-300 sm:grow-0"
            >
              {label}
              {busyLabel && <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
