'use client'

import { ArrowLeft, Circle, CircleCheck, LoaderCircle } from 'lucide-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useEffectEvent, useState } from 'react'
import type { Locale } from '@/i18n/locale-config'
import { errorCode, followJob, videoApi } from '@/lib/video/client'
import { FILM_SHARE, FINAL_ERRORS, type JobStep, type VideoErrorCode, type VideoJob, type VideoProjectDetail } from '@/lib/video/options'
import { ALERT, cx, FOCUS, PRIMARY, ProgressBar, SECONDARY } from './controls'
import { VideoEditor } from './editor'
import { ScriptScreen } from './script-screen'
import { CoverOwnerContext, InstagramContext, MayPublishContext, type CoverOwnerLook, type InstagramState } from './instagram'
import { StockProvider } from './stock'

const ended = (job: VideoJob) => job.status === 'failed' || job.status === 'cancelled'
/** These reasons already say that the credits came back. */
const SAYS_REFUNDED: readonly VideoErrorCode[] = ['script', 'no_pictures', 'pictures_busy', 'tiktok_unreadable', ...FINAL_ERRORS]

/** The video is damaged, or its link outlived it. */
export function UnusableProject({ code }: { code: 'project_broken' | 'project_missing' }) {
  const t = useTranslations('video')
  return (
    <div className="mx-auto max-w-md space-y-4 p-6">
      <p role="alert" className={ALERT}>{t(`errors.${code}`)}</p>
      <Link href="/video" className={cx(SECONDARY, 'h-11')}><ArrowLeft size={16} aria-hidden="true" />{t('editor.back')}</Link>
    </div>
  )
}

/** The editor, or what comes before it: the script to approve, then how far the reel is while the worker makes it. Until then nothing here may save. */
export function VideoWorkspace({ project: first, locale, instagram, mayPublish, owner, stock }: { project: VideoProjectDetail; locale: Locale; instagram: InstagramState; mayPublish: boolean; owner: CoverOwnerLook; stock: boolean }) {
  const [project, setProject] = useState(first)
  const [turn, setTurn] = useState(0)
  const [openEmpty, setOpenEmpty] = useState(false)
  const [editScript, setEditScript] = useState(false)
  const [arrived, setArrived] = useState(false)
  const load = useCallback(async () => {
    const answer = await videoApi<{ project: VideoProjectDetail }>(`projects/${first.id}`)
    setProject(answer.project)
    setEditScript(false)
    setTurn((before) => before + 1)
  }, [first.id])

  const finish = useCallback(() => load().then(() => setArrived(true)), [load])

  const reel = project.jobs.find((job) => job.kind === 'reel')
  const script = project.jobs.find((job) => job.kind === 'script')
  const unfinished = !project.doc.clips.length && !openEmpty
  if (unfinished && reel?.status !== 'ready' && ((script && (!reel || script.createdAt > reel.createdAt)) || (reel && editScript))) {
    return <ScriptScreen key={turn} job={script ?? null} draft={project.draft} projectId={project.id} title={project.title} reload={load} />
  }
  return unfinished && reel && reel.status !== 'ready'
    ? <ReelProgress key={turn} job={reel} title={project.title} reload={finish} skip={() => setOpenEmpty(true)} edit={project.draft ? () => setEditScript(true) : null} />
    : (
      <InstagramContext value={instagram}>
        <MayPublishContext value={mayPublish}>
          <CoverOwnerContext value={owner}><StockProvider open={stock}><VideoEditor key={turn} project={project} locale={locale} reload={load} /></StockProvider></CoverOwnerContext>
        </MayPublishContext>
        {arrived && <Arrived film={filmOf(reel)} gone={() => setArrived(false)} />}
      </InstagramContext>
    )
}

/** How much of a reel is film, when it was to be mostly film but too little of it was found. */
const filmOf = (reel: VideoJob | undefined): number | null => {
  const film = (reel?.result as { film?: unknown } | null | undefined)?.film
  return typeof film === 'number' && film < 100 * FILM_SHARE ? film : null
}

/** The reel the owner waited for is open. */
function Arrived({ film, gone }: { film: number | null; gone: () => void }) {
  const t = useTranslations('video.halaman.process')
  const end = useEffectEvent(gone)
  useEffect(() => {
    const timer = setTimeout(end, film === null ? 5000 : 12_000)
    return () => clearTimeout(timer)
  }, [film])
  return <p role="status" className="fixed bottom-6 left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-white shadow-lg">{t('arrived')}{film !== null && ` ${t('littleFilm', { film })}`}</p>
}

const STEPS = ['reading', 'dressing', 'voice', 'visuals', 'assembling'] as const
/** What the picture step may be doing instead of just searching. */
const IN_VISUALS: readonly JobStep[] = ['visuals_waiting', 'rewriting']

/** The five steps of a reel, and what became of it when it stops: the reason, the credits, and the way on. */
function ReelProgress({ job: first, title, reload, skip, edit }: { job: VideoJob; title: string; reload: () => Promise<void>; skip: () => void; edit: (() => void) | null }) {
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.process')
  const [job, setJob] = useState(first)
  const [error, setError] = useState<VideoErrorCode | null>(ended(first) ? first.error ?? (first.status === 'cancelled' ? 'cancelled' : 'server') : null)
  const [attempt, setAttempt] = useState(0)
  const [asked, setAsked] = useState(false)
  const following = error === null
  const over = ended(job)

  useEffect(() => {
    if (!following) return
    const leave = new AbortController()
    followJob(first.id, setJob, leave.signal).then(reload).catch((cause: unknown) => {
      if (leave.signal.aborted) return
      // The cancelling this waited for is over: Coba lagi has to work again.
      setAsked(false)
      setError(errorCode(cause))
    })
    return () => leave.abort()
  }, [following, attempt, first.id, reload])

  const follow = () => {
    setAsked(false)
    setAttempt((before) => before + 1)
    setError(null)
  }
  const retry = async () => {
    setAsked(true)
    try {
      await videoApi(`jobs/${first.id}`, { method: 'POST' })
      setJob({ ...first, status: 'pending', step: '', progress: 0, error: null })
      follow()
    } catch (cause) {
      setAsked(false)
      setError(errorCode(cause))
    }
  }
  const cancel = () => {
    setAsked(true)
    videoApi(`jobs/${first.id}`, { method: 'DELETE' }).catch((cause: unknown) => { setAsked(false); setError(errorCode(cause)) })
  }

  const inVisuals = IN_VISUALS.includes(job.step)
  const at = STEPS.findIndex((step) => step === (inVisuals ? 'visuals' : job.step === 'writing' ? 'dressing' : job.step))
  const paying = error === 'quota' || error === 'trial'
  const final = error !== null && FINAL_ERRORS.includes(error)
  return (
    <div className="flex min-h-full items-center justify-center overflow-y-auto p-4 sm:p-6">
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-hairline bg-white p-5 sm:p-6">
        <Link href="/video" className={cx('inline-flex min-h-11 items-center gap-1.5 text-sm text-ink-muted hover:text-ink', FOCUS)}><ArrowLeft size={16} aria-hidden="true" />{t('editor.back')}</Link>
        <div>
          <h1 className="text-xl font-semibold text-ink">{following ? t('reel.title') : !over ? h('lost') : t(error === 'cancelled' ? 'reel.cancelled' : 'reel.failed')}</h1>
          <p className="mt-1 text-sm break-words text-ink-muted">{title}</p>
        </div>
        {following ? (
          <>
            <div className="flex items-center gap-3">
              <ProgressBar label={t('reel.title')} percent={job.progress} />
              <span aria-hidden="true" className="w-10 text-right text-sm font-semibold text-ink tabular-nums">{job.progress}%</span>
            </div>
            {/* Only the step is read out, not every percent. */}
            <p role="status" className="sr-only">{t(`steps.${job.step || 'waiting'}`)}</p>
            <ol className="space-y-1">
              {STEPS.map((step, index) => {
                const [done, now] = [index < at, index === at]
                return (
                  <li key={step} aria-current={now ? 'step' : undefined} className={cx('flex min-h-9 items-center gap-3 rounded-lg px-2 text-sm', now ? 'bg-accent-soft/45 font-semibold text-ink' : done ? 'text-ink' : 'text-ink-muted')}>
                    {done ? <CircleCheck size={18} className="text-mint-ink" aria-hidden="true" /> : now ? <LoaderCircle size={18} className="animate-spin text-accent motion-reduce:animate-none" aria-hidden="true" /> : <Circle size={18} className="text-zinc-300" aria-hidden="true" />}
                    {t(`steps.${now && job.step ? job.step : step}`)}{done && <span className="sr-only">{h('stepDone')}</span>}
                  </li>
                )
              })}
            </ol>
            <p className="text-sm text-ink-muted">{at < 0 && `${h('queued')} `}{h('leave')}</p>
            <button type="button" disabled={asked} className={cx(SECONDARY, 'h-11')} onClick={cancel}>{asked ? h('cancelling') : t('reel.cancel')}</button>
          </>
        ) : !over ? (
          <>
            <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{t(`errors.${error}`)} {h('lostText')}</p>
            <button type="button" className={cx(PRIMARY, 'h-11')} onClick={follow}>{h('look')}</button>
          </>
        ) : (
          <>
            <div role="alert" className={cx('space-y-1', error === 'cancelled' ? 'rounded-lg border border-hairline bg-zinc-100 px-3 py-2 text-sm text-ink' : ALERT)}>
              {error !== 'cancelled' && <p>{t(`errors.${error}`)}</p>}
              {!paying && !SAYS_REFUNDED.includes(error) && <p>{t('reel.refunded')}</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {final ? null : paying ? <Link href="/langganan" className={cx(PRIMARY, 'h-11')}>{h('options')}</Link>
                : <button type="button" disabled={asked} className={cx(PRIMARY, 'h-11')} onClick={() => void retry()}>{t('reel.retry')}</button>}
              {edit && !final && <button type="button" disabled={asked} className={cx(SECONDARY, 'h-11')} onClick={edit}>{t('reel.edit')}</button>}
              <Link href="/boost" className={cx(final ? PRIMARY : SECONDARY, 'h-11')}>{h(final ? 'toCarousel' : 'toBoost')}</Link>
              <button type="button" className={cx('-ml-2 h-11 rounded-lg px-2 text-sm font-semibold text-accent-deep hover:underline', FOCUS)} onClick={skip}>{t('reel.empty')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
