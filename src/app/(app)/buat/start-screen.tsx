'use client'

import { ArrowRight, Lightbulb, LoaderCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { ReactNode, Ref } from 'react'
import { CancelGenerationButton } from '@/components/cancel-generation-button'
import { InstagramIcon } from '@/components/platform-icons'
import { AttachedImage, AttachImageButton, type ImageAttachment } from './image-attachment'
import { TopicText } from './topic-text'

type Step = 'topic' | 'check' | 'done'

/** What this page makes, and the steps to it. `checked` is off where the slides are made without a look at them first. */
export function StartHead({ checked }: { checked: boolean }) {
  const t = useTranslations('editor.start')
  const steps: Step[] = checked ? ['topic', 'check', 'done'] : ['topic', 'done']
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <h2 className="text-xl font-semibold text-balance text-ink">{t('title')}</h2>
      <ol aria-label={t('steps.label')} className="flex items-center text-sm">
        {steps.map((step, index) => (
          <li key={step} aria-current={index === 0 ? 'step' : undefined} className={`flex items-center gap-2 whitespace-nowrap ${index === 0 ? 'font-semibold text-ink' : 'text-ink-muted'}`}>
            {index > 0 && <span aria-hidden="true" className="ml-2 h-px w-4 bg-hairline sm:w-5" />}
            <span aria-hidden="true" className={`flex size-6 items-center justify-center rounded-full text-xs tabular-nums ${index === 0 ? 'bg-accent font-semibold text-white' : 'border border-hairline bg-white'}`}>{index + 1}</span>
            {t(`steps.${step}`)}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Said before anything is typed: without Instagram nothing can be made yet. */
export function ConnectLine() {
  const t = useTranslations('editor.start')
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="min-w-0 flex-1 basis-56">{t('connect')}</p>
      {/* A plain link: this is a route handler that leaves the site, not a page. */}
      <a href="/api/auth/instagram/start" target="_self" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 font-semibold text-white transition-colors hover:bg-accent-deep">
        <InstagramIcon size={16} />{t('connectButton')}
      </a>
    </div>
  )
}

interface TopicCardProps {
  text: string
  onText: (text: string) => void
  onSend: () => void
  format: (text: string) => ReactNode
  /** A carousel or its slides are being made. */
  busy: boolean
  picture: ImageAttachment
  photoNote?: string
  /** What the attached picture is for; asked while there is one. */
  question: ReactNode
  /** Mimo Chat can be used; else the way out is the ready ideas on this page. */
  toMimo: boolean
  onNoIdea: () => void
  field: Ref<HTMLTextAreaElement>
}

export function TopicCard({ text, onText, onSend, format, busy, picture, photoNote, question, toMimo, onNoIdea, field }: TopicCardProps) {
  const t = useTranslations('editor.start')
  return (
    <section data-tour="topik" className="rounded-2xl border border-hairline bg-white p-4">
      <p className="text-sm text-ink-muted"><span className="mr-2 font-semibold text-ink">{t('topic')}</span>{t('topicHint')}</p>
      <div data-tour="tulis-topik" className="mt-2 max-h-[30vh] overflow-y-auto overscroll-contain rounded-xl border border-zinc-300 bg-white px-3 py-2.5 transition-[border-color,box-shadow] [scrollbar-width:thin] focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/15 md:max-h-[40vh]">
        <TopicText text={text} onText={onText} onSend={onSend} format={format} readOnly={busy} placeholder={t('placeholder')} label={t('topicLabel')} picture={picture} className="min-h-[56px] text-base md:min-h-[46px] md:text-sm" field={field} />
      </div>
      {picture.image && <div className="mt-2"><AttachedImage attachment={picture} note={photoNote ?? ''} />{question}</div>}
      <div className="mt-1 -mb-2 -ml-2 flex flex-wrap items-center justify-between">
        <AttachImageButton attachment={picture} disabled={busy} label={t('attach')} short={t('attachShort')} />
        <button type="button" onClick={onNoIdea} disabled={busy} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-semibold text-accent-deep transition-colors hover:underline disabled:opacity-60">
          <Lightbulb size={16} aria-hidden="true" />
          {toMimo ? <><span className="hidden sm:inline">{t('noIdea')}</span><span className="sm:hidden">{t('noIdeaShort')}</span></> : t('noIdeaReady')}
        </button>
      </div>
    </section>
  )
}

interface StartBarProps {
  empty: boolean
  /** Words of the main button. */
  label: string
  onMain: () => void
  /** Straight to the carousel, without a look at its slides; null where there is no such way. */
  direct: { cost: string; onClick: () => void } | null
  /** The slides come to check before anything is drawn. */
  checked: boolean
  /** Why it can't go on, or what went wrong. */
  problem: string | null
  blocked: boolean
  busyLabel: string | null
  reading: boolean
  onCancel?: () => void
  cancelling: boolean
}

/** Under the start of a new post, always in sight: what the topic becomes. */
export function StartBar({ empty, label, onMain, direct, checked, problem, blocked, busyLabel, reading, onCancel, cancelling }: StartBarProps) {
  const t = useTranslations('editor.start')
  const off = empty || blocked || busyLabel !== null || reading
  return (
    <div className="shrink-0 border-t border-hairline bg-white px-4 pt-3 pb-3 md:px-8 md:pb-4">
      <div className="mx-auto max-w-[680px]">
        {problem && !busyLabel && <p role="alert" className="mb-2 text-sm text-red-700">{problem}</p>}
        <div className="flex items-center gap-2">
          <p role="status" className="sr-only min-w-0 flex-1 text-sm text-pretty text-ink-muted md:not-sr-only">{busyLabel ?? (empty ? t('needTopic') : checked ? t('checkFirst') : '')}</p>
          {busyLabel && onCancel ? <CancelGenerationButton onClick={onCancel} pending={cancelling} /> : direct && (
            <button type="button" onClick={direct.onClick} disabled={off}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-full border border-zinc-300 bg-white px-4 text-sm font-semibold whitespace-nowrap text-ink transition-colors hover:bg-zinc-50 disabled:text-ink-muted disabled:opacity-60 md:flex-none">
              {t('direct')}<span className="hidden md:inline">&nbsp;· {direct.cost}</span>
            </button>
          )}
          <button data-tour="tombol-buat" type="button" onClick={onMain} disabled={off}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-center text-sm font-semibold text-white transition-colors hover:bg-accent-deep disabled:bg-zinc-300 md:flex-none md:px-5">
            {busyLabel ?? label}
            {busyLabel ? <LoaderCircle size={16} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ArrowRight size={16} className="shrink-0" aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>
  )
}
