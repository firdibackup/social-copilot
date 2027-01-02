'use client'

import { useTranslations } from 'next-intl'

import { LoaderCircle, ShieldCheck, Sparkles, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { alertDialog } from '@/components/confirm-dialog'
import { deleteIdeaAction, generateIdeasAction, ideaJobAction } from './content-actions'
import { saveBeforeNavigation } from './use-save-before-navigation'

/** Opens an idea with its title as the topic. Nothing is written and no quota is used until its owner asks for the slides. */
export function OpenIdeaButton({ id, className, children }: { id: string; className: string; children: (opening: boolean) => ReactNode }) {
  const router = useRouter()
  const lock = useRef(false)
  const [saving, setSaving] = useState(false)
  // Opening the idea's page takes a moment on the server: the row keeps its spinner until that page shows.
  const [opening, startOpening] = useTransition()
  const pending = saving || opening
  return (
    <button type="button" disabled={pending} aria-busy={pending} className={`${className} ${pending ? 'cursor-wait bg-accent-soft' : ''}`} onClick={async () => {
      if (lock.current) return
      lock.current = true
      setSaving(true)
      if (await saveBeforeNavigation()) startOpening(() => router.push(`/buat?ide=${id}`))
      lock.current = false
      setSaving(false)
    }}>
      {children(pending)}
    </button>
  )
}

/** How often the button looks at a search; one takes 30 to 90 seconds. */
const IDEA_POLL_MS = 2_000

/**
 * New ideas from the brand kit. The worker finds them (idea_jobs), so the owner may close the page; the button follows
 * the search, picks it up again after a reload, and refreshes the list when it ends.
 */
export function FindIdeasButton() {
  const t = useTranslations('editor.ideaButtons')

  const FAILED = t('message1')

  const router = useRouter()
  const button = useRef<HTMLButtonElement>(null)
  const scrollTop = useRef<number | null>(null)
  const [jobId, setJobId] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const [refreshing, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const pending = starting || jobId !== null || refreshing

  // A search still going after a reload, or started in another tab: follow it.
  useEffect(() => {
    let live = true
    ideaJobAction().then((job) => { if (live && job) setJobId(job.id) }, () => undefined)
    return () => { live = false }
  }, [])

  useEffect(() => {
    if (!jobId) return
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const look = async () => {
      const job = await ideaJobAction(jobId).catch(() => undefined)
      if (!live) return
      // undefined: the server could not be reached this time; look again.
      if (job === undefined || job?.status === 'pending' || job?.status === 'running') {
        timer = setTimeout(look, IDEA_POLL_MS)
        return
      }
      if (job?.status === 'failed') setError(job.error ?? FAILED)
      const list = button.current?.closest<HTMLElement>('[data-content-list-scroll]')
      scrollTop.current = list?.scrollTop ?? null
      setJobId(null)
      startTransition(() => router.refresh())
    }
    timer = setTimeout(look, IDEA_POLL_MS)
    return () => { live = false; clearTimeout(timer) }
  }, [jobId, router, FAILED])

  // Restore the list's own scroller after the refreshed server tree commits, before paint.
  useLayoutEffect(() => {
    if (refreshing || scrollTop.current === null) return
    const list = button.current?.closest<HTMLElement>('[data-content-list-scroll]')
    if (list) list.scrollTop = scrollTop.current
    scrollTop.current = null
  }, [refreshing])

  return (
    <div className="flex flex-col items-end">
      <button data-tour="cari-ide"
        ref={button}
        type="button"
        disabled={pending}
        onClick={async () => {
          setError(null)
          setStarting(true)
          const result = await generateIdeasAction().catch(() => ({ error: FAILED }))
          setStarting(false)
          if ('error' in result) setError(result.error)
          else setJobId(result.jobId)
        }}
        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent-soft disabled:opacity-60"
      >
        {pending ? (
          <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
        ) : (
          <Sparkles size={14} aria-hidden="true" />
        )}
        {pending ? t('message3') : t('message4')}
      </button>
      {jobId && (
        <p role="status" className="mt-1 flex max-w-[240px] items-start gap-1.5 rounded-lg border border-mint bg-mint/55 px-2 py-1 text-left text-[11.5px] font-semibold leading-snug text-mint-ink">
          <ShieldCheck size={13} strokeWidth={2.25} aria-hidden="true" className="mt-px shrink-0" />
          {t('leave')}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-1 max-w-[240px] text-right text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}

/** How long a deleted idea can still come back. */
const UNDO_MS = 7_000

/**
 * The ideas on their way out. Nothing is deleted before the time for Urungkan is over; the clock runs on when another
 * page is opened, and a page closed earlier keeps the idea.
 */
export function useDeletedIdeas() {
  const t = useTranslations('editor.ideaButtons')
  const [out, setOut] = useState<ReadonlyMap<string, 'undo' | 'gone'>>(new Map())
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const mark = (id: string, next: 'undo' | 'gone' | null) => setOut((now) => {
    const then = new Map(now)
    if (next) then.set(id, next)
    else then.delete(id)
    return then
  })
  return {
    state: (id: string) => out.get(id) ?? null,
    remove: (id: string) => {
      mark(id, 'undo')
      timers.current.set(id, setTimeout(async () => {
        mark(id, 'gone')
        const error = await deleteIdeaAction(id).catch(() => t('message1'))
        if (!error) return
        mark(id, null)
        await alertDialog({ title: t('message6'), description: error, tone: 'danger' })
      }, UNDO_MS))
    },
    undo: (id: string) => {
      clearTimeout(timers.current.get(id))
      mark(id, null)
    },
  }
}

/** Where the idea stood: the way back. */
export function DeletedIdea({ onUndo }: { onUndo: () => void }) {
  const t = useTranslations('editor.ideaButtons')
  return (
    <p role="status" className="flex min-h-11 items-center gap-2 px-2 text-sm text-ink-muted">
      {t('deleted')}
      <button type="button" autoFocus onClick={onUndo} className="min-h-11 px-1 font-semibold text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-accent">{t('undo')}</button>
    </p>
  )
}

export function DeleteIdeaButton({ onDelete }: { onDelete: () => void }) {
  const t = useTranslations('editor.ideaButtons')
  return (
    <button
      type="button"
      aria-label={t('message5')}
      onClick={onDelete}
      className="absolute top-1/2 right-0 -translate-y-1/2 rounded-md p-1.5 text-ink-soft opacity-0 transition-opacity group-hover:opacity-100 hover:bg-zinc-100 hover:text-ink focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
    >
      <X size={14} aria-hidden="true" />
    </button>
  )
}
