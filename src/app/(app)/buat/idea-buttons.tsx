'use client'

import { useTranslations } from 'next-intl'

import { LoaderCircle, ShieldCheck, Sparkles, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { alertDialog } from '@/components/confirm-dialog'
import { useStorageFull } from '@/components/storage-full'
import { deleteIdeaAction, generateIdeasAction, generateScriptAction, ideaJobAction } from './content-actions'
import { saveBeforeNavigation } from './use-save-before-navigation'



/** Enqueue before navigation: clicking an idea creates its durable draft exactly once. */
export function OpenIdeaButton({ id, ready, className, children }: { id: string; ready: boolean; className: string; children: (opening: boolean) => ReactNode }) {
  const t = useTranslations('editor.ideaButtons')

  const FAILED = t('message1')

  const router = useRouter()
  const storageFull = useStorageFull()
  const lock = useRef(false)
  const [saving, setPending] = useState(false)
  // Opening the idea's page takes a moment on the server: the row keeps its spinner until that page shows.
  const [opening, startOpening] = useTransition()
  const pending = saving || opening
  const [error, setError] = useState<string | null>(null)
  return <>
    <button type="button" disabled={pending} aria-busy={pending} className={`${className} ${pending ? 'cursor-wait bg-accent-soft' : ''}`} onClick={async () => {
      if (lock.current) return
      lock.current = true
      setPending(true)
      setError(null)
      if (!(await saveBeforeNavigation())) {
        lock.current = false
        setPending(false)
        return
      }
      if (ready) {
        startOpening(() => router.push(`/buat?ide=${id}`))
        lock.current = false
        setPending(false)
        return
      }
      const result = await generateScriptAction(id).catch(() => ({ error: FAILED }))
      if ('error' in result) setError(storageFull(result.error) ? null : result.error)
      else startOpening(() => { router.push(`/buat?id=${result.postId}`); router.refresh() })
      lock.current = false
      setPending(false)
    }}>
      {children(pending)}
    </button>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </>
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

export function DeleteIdeaButton({ id, hide, restore }: { id: string; hide: () => void; restore: () => void }) {
  const t = useTranslations('editor.ideaButtons')

  const FAILED = t('message1')

  const [pending, startTransition] = useTransition()

  return (
    <button
      type="button"
      aria-label={t('message5')}
      disabled={pending}
      onClick={() => startTransition(async () => {
        hide()
        const error = await deleteIdeaAction(id).catch(() => FAILED)
        if (error) {
          restore()
          await alertDialog({ title: t('message6'), description: error, tone: 'danger' })
        }
      })}
      className="absolute top-1/2 right-0 -translate-y-1/2 rounded-md p-1.5 text-ink-soft opacity-0 transition-opacity group-hover:opacity-100 hover:bg-zinc-100 hover:text-ink focus-visible:opacity-100 disabled:opacity-40"
    >
      <X size={14} aria-hidden="true" />
    </button>
  )
}
