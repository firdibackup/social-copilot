'use client'

import { ArrowUp, LoaderCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { CancelGenerationButton } from '@/components/cancel-generation-button'
import { AttachedImage, AttachImageButton, pastedImage, useImageAttachment, type ImageAttachment } from './image-attachment'

interface ComposerProps {
  placeholder: string
  /** What a send costs, e.g. "≈ 6,3% kuota". */
  cost: string | null
  /** Words on the send button, e.g. "Buat carousel · ≈ 6,3% kuota"; it then carries the cost, and the hint doesn't. */
  sendLabel?: string
  /** Why sending is off right now, shown instead of the cost. */
  blocked: string | null
  /** Set while a request of the editor runs, e.g. "Membuat ulang slide 2…". */
  busyLabel: string | null
  onCancel?: () => void
  cancelling?: boolean
  /** The text, when the editor holds it, e.g. an idea's script the AI writes into it; the box then never clears it. */
  text?: string
  onTextChange?: (text: string) => void
  /** The text can't be changed, e.g. while the AI writes it. */
  readOnly?: boolean
  /** Draws the text formatted, e.g. as a script. It lies under the plain textarea, so it may change color and stroke only. */
  format?: (text: string) => ReactNode
  /** One image may go along with the request. Off for caption edits, which keep it for when it is on again. */
  canAttach: boolean
  /** Set when the image is used as a photo of the post: what happens to it, said beside it. */
  photoNote?: string
  /** The image, when the editor holds it. */
  picture?: ImageAttachment
  /** The attachment is a JPEG data URL. True clears the text and the attachment. */
  onSend: (text: string, attachment: string | null) => Promise<boolean>
  /** A second way to send the same text, as quiet words beside the button. */
  secondary?: { label: string; onSend: (text: string, attachment: string | null) => Promise<boolean> }
  /** Options above the text: new content's slide count and format, or what the edit is for. */
  children?: ReactNode
}


// One box model for the textarea and the copy under it, so both wrap the same.
const TEXT = 'min-h-[43px] w-full whitespace-pre-wrap break-words px-1 text-[13px] leading-relaxed'

/**
 * The AI box at the foot of the editor, typed like a text editor: Enter is a new line, Ctrl/⌘+Enter or the button
 * sends. One image can go along, picked with the image button or pasted, for the AI to follow or show as the text
 * says.
 */
export function Composer({
  placeholder,
  cost,
  sendLabel,
  blocked,
  busyLabel,
  onCancel,
  cancelling = false,
  text: heldText,
  onTextChange,
  readOnly = false,
  format,
  canAttach,
  photoNote,
  picture: heldPicture,
  onSend,
  secondary,
  children,
}: ComposerProps) {
  const t = useTranslations('editor.composer')
  const SEND_HINT = t('message2')

  const ATTACH_PLACEHOLDER = t('message3')

  const [ownText, setOwnText] = useState('')
  const text = heldText ?? ownText
  const ownPicture = useImageAttachment()
  const picture = heldPicture ?? ownPicture
  const [sending, setSending] = useState(false)
  const sendLock = useRef(false)
  const attachment = canAttach ? picture.image : null
  const busy = sending || busyLabel !== null
  const canSend = text.trim() !== '' && !busy && !picture.reading && !readOnly && blocked === null

  function type(next: string) {
    setOwnText(next)
    onTextChange?.(next)
    picture.clearError()
  }

  async function send(by = onSend) {
    if (!canSend || sendLock.current) return
    sendLock.current = true
    const sent = text.trim()
    const sentAttachment = attachment
    setSending(true)
    try {
      if (await by(sent, sentAttachment)) {
        // Only what went out: the box stays live during a long request, and what was added meanwhile stays.
        if (heldText === undefined) setOwnText((current) => (current.trim() === sent ? '' : current))
        if (sentAttachment) picture.clear(sentAttachment)
      }
    } finally {
      sendLock.current = false
      setSending(false)
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return
    event.preventDefault()
    void send()
  }

  function onPaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    if (!canAttach || readOnly) return
    const image = pastedImage(event)
    if (!image) return
    event.preventDefault()
    void picture.attach(image)
  }

  const idle = picture.error ?? blocked ?? [sendLabel ? null : cost, secondary ? null : SEND_HINT].filter(Boolean).join(' · ')

  return (
    <div data-tour="topik" className="rounded-2xl border border-hairline bg-white p-3 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.18)]">
      {children && <div className="mb-2 flex flex-wrap items-center gap-2">{children}</div>}
      {canAttach && <AttachedImage attachment={picture} note={photoNote ?? t('message8')} />}
      <div data-tour="tulis-topik" className="max-h-[30vh] overflow-y-auto md:max-h-[40vh] overscroll-contain [scrollbar-width:thin]">
        <div className="relative">
          {/* Sizes the box to its text, also in browsers without field-sizing, and shows the formatted text. */}
          <div
            aria-hidden="true"
            className={`${TEXT} pointer-events-none ${format ? 'text-ink' : 'invisible'} ${readOnly ? 'opacity-50' : ''}`}
          >
            {format ? format(text) : text}
            {'\u200b'}
          </div>
          <textarea
            value={text}
            onChange={(event) => type(event.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            readOnly={readOnly}
            placeholder={attachment && !photoNote ? ATTACH_PLACEHOLDER : placeholder}
            aria-label={placeholder}
            className={`${TEXT} absolute inset-0 resize-none overflow-hidden border-0 bg-transparent caret-accent selection:bg-accent/20 placeholder:text-ink-soft focus:outline-none ${format ? 'text-transparent' : 'text-ink'}`}
          />
        </div>
      </div>
      <div className={`mt-1 flex items-center gap-2 ${secondary ? 'flex-wrap justify-end' : ''}`}>
        {canAttach && <AttachImageButton attachment={picture} disabled={readOnly} />}
        <span
          role={busy ? 'status' : picture.error ? 'alert' : undefined}
          className={`min-w-0 flex-1 text-xs ${secondary && (picture.error || blocked) ? 'order-first basis-full' : 'truncate'} ${picture.error && !busy ? 'text-red-700' : 'text-ink-muted'}`}
        >
          {busy ? (busyLabel ?? t('message11')) : idle}
        </span>
        {secondary && !busy && (
          <button
            type="button"
            onClick={() => void send(secondary.onSend)}
            disabled={!canSend}
            className="min-h-10 shrink-0 rounded-full px-3 text-sm font-medium text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink disabled:opacity-60 md:min-h-9"
          >
            {secondary.label}
          </button>
        )}
        {busy && onCancel ? <CancelGenerationButton onClick={onCancel} pending={cancelling} /> : <button
          data-tour="tombol-buat"
          type="button"
          onClick={() => void send()}
          disabled={!canSend}
          aria-label={sendLabel ?? t('message12')}
          title={SEND_HINT}
          className={`flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full text-white transition-colors ${sendLabel ? 'px-4 text-sm font-semibold whitespace-nowrap' : 'w-9'} ${canSend ? 'bg-accent hover:bg-accent-deep' : 'bg-zinc-300'}`}
        >
          {sendLabel && <span>{sendLabel}</span>}
          {busy ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : <ArrowUp size={18} aria-hidden="true" />}
        </button>}
      </div>
    </div>
  )
}
