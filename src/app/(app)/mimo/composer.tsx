'use client'

import { useTranslations, useLocale } from 'next-intl'

import { FileText, Lock, Paperclip, Send, X } from 'lucide-react'
import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react'
import {
  ATTACHMENT_ACCEPT,
  attachmentsProblem,
  checkAttachment,
  MESSAGE_MAX_LENGTH,
  type AttachmentKind,
} from '@/lib/chat-options'
import { ATTACHMENT_ROLES } from '@/lib/attachment-options'
import { toReferenceJpeg } from '@/lib/image'
import { MIMO_SENT_EVENT } from '@/lib/mascot-expression'
import { joinCarried } from '@/lib/mimo-carry'
import { GrowingTextarea } from '@/components/growing-textarea'
import { MimoMascot } from '@/components/mimo-mascot'
import { pastedImages, usePagePaste, type PasteEvent } from '@/lib/paste'
import { formatBytes } from './cards'

const ICON_BUTTON =
  'inline-flex size-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink disabled:opacity-50'

/** Text put in the box from outside, e.g. a suggestion; `at` makes the same text count again. */
export interface Draft {
  text: string
  at: number
  /** Carried from Buat: it joins what already waits in the box instead of replacing it. */
  join?: boolean
}

interface Attachment {
  file: File
  kind: AttachmentKind
  /** A picture as it stands small in the box. */
  preview: string | null
}

interface ChatComposerProps {
  busy: boolean
  deepSearch: boolean
  /** Intel Kompetitor runs per day on the plan; 0 locks the switch. */
  researchDaily: number
  onToggleDeepSearch: () => void
  /** True once the message went out: the box clears. */
  onSend: (text: string, files: File[]) => Promise<boolean>
  draft: Draft | null
}

/** The long side a picture is sent at: fine print and prices in it stay readable, and the request stays small. */
const SENT_EDGE = 1600

async function shrink(attachment: Attachment, fallbackName: string): Promise<File> {
  if (attachment.kind !== 'image') return attachment.file
  const { blob } = await toReferenceJpeg(attachment.file, SENT_EDGE)
  const name = attachment.file.name.replace(/\.[^.]+$/, '') || fallbackName
  return new File([blob], `${name}.jpg`, { type: 'image/jpeg' })
}

export function ChatComposer({ busy, deepSearch, researchDaily, onToggleDeepSearch, onSend, draft }: ChatComposerProps) {
  const t = useTranslations('mimo.composer')
  const locale = useLocale()
  const [text, setText] = useState('')
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [problem, setProblem] = useState<string | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [seenDraft, setSeenDraft] = useState<Draft | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)

  if (draft && draft !== seenDraft) {
    setSeenDraft(draft)
    setText(draft.join ? joinCarried(text, draft.text) : draft.text)
  }

  useEffect(() => {
    // A suggestion to finish, e.g. "Pelajari akun @": the cursor waits at its end.
    const box = field.current
    if (!seenDraft || !box) return
    box.focus()
    box.setSelectionRange(box.value.length, box.value.length)
  }, [seenDraft])

  const disabled = busy || preparing
  const locked = researchDaily < 1
  const intelOn = deepSearch && !locked
  const canSend = !disabled && (text.trim() !== '' || attachments.length > 0)

  function pick(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    add(files)
  }

  /** What the picture is for, put into words in the box for the owner to finish. */
  function say(words: string) {
    setText(words)
    const box = field.current
    if (!box) return
    box.focus()
    requestAnimationFrame(() => box.setSelectionRange(box.value.length, box.value.length))
  }

  function remove(taken: Attachment) {
    forget([taken])
    setAttachments((current) => current.filter((attachment) => attachment !== taken))
  }

  function add(files: File[]) {
    const fresh: { file: File; kind: AttachmentKind }[] = []
    for (const file of files) {
      const check = checkAttachment(file, locale)
      if ('error' in check) {
        setProblem(check.error)
        return
      }
      fresh.push({ file, kind: check.kind })
    }
    const tooMany = attachmentsProblem([...attachments, ...fresh].map((attachment) => attachment.kind), locale)
    if (tooMany) {
      setProblem(tooMany)
      return
    }
    setProblem(null)
    setAttachments([...attachments, ...fresh.map((one) => ({ ...one, preview: one.kind === 'image' ? URL.createObjectURL(one.file) : null }))])
  }

  function onPaste(event: PasteEvent) {
    const images = pastedImages(event)
    if (!images || disabled) return
    event.preventDefault()
    if (images.length > 0) add(images)
    else setProblem(t('pasteLink'))
  }
  usePagePaste(onPaste)

  async function submit() {
    if (!canSend) return
    setProblem(null)
    setPreparing(true)
    let files: File[]
    try {
      files = await Promise.all(attachments.map((attachment) => shrink(attachment, t('imageName'))))
    } catch {
      setPreparing(false)
      setProblem(t('imageError'))
      return
    }
    setPreparing(false)
    // Mimo cheers as the message leaves.
    dispatchEvent(new Event(MIMO_SENT_EVENT))
    const sent = text
    const sentAttachments = attachments
    setText('')
    setAttachments([])
    if (await onSend(sent.trim(), files)) forget(sentAttachments)
    else {
      // Not sent: give the owner their message back.
      setText((current) => current || sent)
      setAttachments((current) => (current.length > 0 ? current : sentAttachments))
    }
    field.current?.focus()
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (!event.repeat) void submit()
  }

  return (
    <div data-tour="mimo-tulis" className="space-y-2">
      <div className="flex items-end gap-2.5">
      {/* Mimo listens beside the box: its face follows what is typed, and it cheers when the message goes. */}
      <MimoMascot size={40} composer mood={busy ? 'thinking' : 'idle'} className="mb-1 shrink-0 max-sm:hidden" />
      <div className="min-w-0 flex-1 rounded-xl border border-hairline bg-paper focus-within:border-zinc-400">
        {attachments.length > 0 && (
          <ul className="flex flex-wrap items-end gap-3 px-3 pt-4">
            {attachments.map((attachment, index) => (
              <Attached key={`${attachment.file.name}-${index}`} attachment={attachment} onRemove={() => remove(attachment)} />
            ))}
          </ul>
        )}
        {text.trim() === '' && !disabled && attachments.some(({ kind }) => kind === 'image') && (
          <div role="group" aria-label={t('use.title')} className="px-3 pt-3">
            <p className="text-sm font-semibold text-ink">{t('use.title')}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ATTACHMENT_ROLES.map((role) => (
                <button key={role} type="button" onClick={() => say(t(`use.${role}.words`))} className="inline-flex min-h-10 items-center rounded-full border border-hairline bg-white px-3 text-[13px] font-semibold text-ink transition-colors hover:border-accent/30 hover:bg-zinc-50">
                  {t(`use.${role}.name`)}
                </button>
              ))}
            </div>
          </div>
        )}
        <GrowingTextarea
          ref={field}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          rows={2}
          maxLength={MESSAGE_MAX_LENGTH}
          placeholder={t('placeholder')}
          aria-label={t('message')}
          data-mimo-field=""
          className="block w-full border-0 bg-transparent px-3 pt-3 pb-1 text-base leading-6 text-ink placeholder:text-ink-soft focus:outline-none"
        />
        <div className="flex items-center gap-2 px-2 pt-1 pb-2">
          <input ref={picker} type="file" accept={ATTACHMENT_ACCEPT} multiple onChange={pick} className="hidden" />
          <button
            type="button"
            onClick={() => picker.current?.click()}
            disabled={disabled}
            aria-label={t('attach')}
            title={t('attach')}
            className={ICON_BUTTON}
          >
            <Paperclip size={18} aria-hidden="true" />
          </button>
          <label
            data-tour="mimo-intel"
            title={locked ? t('locked') : undefined}
            className={`inline-flex items-center gap-2 rounded-full px-2 py-1 text-xs font-medium text-ink-muted select-none ${locked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-zinc-100'}`}
          >
            <span className="relative inline-flex h-4 w-7 shrink-0">
              <input
                type="checkbox"
                role="switch"
                checked={intelOn}
                disabled={locked}
                aria-describedby="mimo-intel-hint"
                onChange={onToggleDeepSearch}
                className="peer sr-only"
              />
              <span className="absolute inset-0 rounded-full bg-zinc-300 transition-colors peer-checked:ai-gradient peer-focus-visible:ring-2 peer-focus-visible:ring-ink/20" />
              <span className="absolute top-0.5 left-0.5 size-3 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-3" />
            </span>
            {locked && <Lock size={12} aria-hidden="true" />}
            <span className={intelOn ? 'ai-gradient-text font-semibold' : undefined}>{t('intel')}</span>
          </label>
          <span id="mimo-intel-hint" className="hidden text-[11px] text-ink-soft sm:inline">
            {locked ? t('locked') : intelOn ? t('active', { count: researchDaily }) : t('research')}
          </span>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canSend}
            aria-label={disabled ? t('sending') : t('send')}
            title={t('send')}
            className="ml-auto inline-flex size-9 items-center justify-center rounded-full bg-accent text-white transition-colors hover:bg-accent-deep disabled:opacity-50"
          >
            <Send size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      </div>
      {problem && (
        <p role="alert" className="text-xs text-red-700">
          {problem}
        </p>
      )}
    </div>
  )
}

/** The browser keeps a picture's preview until it is told to let go. */
function forget(gone: Attachment[]) {
  for (const { preview } of gone) if (preview) URL.revokeObjectURL(preview)
}

function Attached({ attachment, onRemove }: { attachment: Attachment; onRemove: () => void }) {
  const t = useTranslations('mimo.composer')
  const locale = useLocale()
  if (attachment.preview) {
    return (
      <li className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local preview; the optimizer cannot load a blob URL */}
        <img src={attachment.preview} alt={attachment.file.name} className="size-16 rounded-xl border border-hairline object-cover" />
        <button
          type="button"
          onClick={onRemove}
          aria-label={t('remove', { name: attachment.file.name })}
          className="absolute -top-2 -right-2 inline-flex size-6 items-center justify-center rounded-full bg-ink text-white shadow-sm after:absolute after:-inset-2"
        >
          <X size={13} aria-hidden="true" />
        </button>
      </li>
    )
  }
  return (
    <li className="inline-flex max-w-full items-center gap-2 rounded-lg border border-hairline bg-zinc-50 py-1 pr-1 pl-2 text-xs text-ink">
      <FileText size={14} strokeWidth={1.75} className="shrink-0 text-red-600" aria-hidden="true" />
      <span className="max-w-[12rem] truncate font-medium">{attachment.file.name}</span>
      <span className="shrink-0 text-ink-muted">{formatBytes(attachment.file.size, locale)}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={t('remove', { name: attachment.file.name })}
        className="rounded p-0.5 text-ink-soft hover:bg-zinc-200 hover:text-ink"
      >
        <X size={12} aria-hidden="true" />
      </button>
    </li>
  )
}
