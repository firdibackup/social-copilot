'use client'

import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useState } from 'react'
import type { Locale } from '@/i18n/locale-config'
import { errorCode, followJob, videoApi } from '@/lib/video/client'
import type { VideoErrorCode, VideoJob, VideoProjectDetail } from '@/lib/video/options'
import { ALERT, FOCUS, PRIMARY, ProgressBar, SECONDARY } from './controls'
import { VideoEditor } from './editor'

export function BrokenProject() {
  const t = useTranslations('video')
  return (
    <div className="mx-auto max-w-md space-y-4 p-6">
      <p role="alert" className={ALERT}>{t('errors.project_broken')}</p>
      <Link href="/video" className={SECONDARY}><ArrowLeft size={16} aria-hidden="true" />{t('editor.back')}</Link>
    </div>
  )
}

/** The editor, or how far the reel is while the worker still makes it: until then nothing here may save. */
export function VideoWorkspace({ project: first, locale }: { project: VideoProjectDetail; locale: Locale }) {
  const [project, setProject] = useState(first)
  const [turn, setTurn] = useState(0)
  const [openEmpty, setOpenEmpty] = useState(false)
  const load = useCallback(async () => {
    const answer = await videoApi<{ project: VideoProjectDetail }>(`projects/${first.id}`)
    setProject(answer.project)
    setTurn((before) => before + 1)
  }, [first.id])

  const reel = project.jobs.find((job) => job.kind === 'reel')
  const unfinished = reel && reel.status !== 'ready' && !project.doc.clips.length && !openEmpty
  return unfinished
    ? <ReelProgress key={turn} job={reel} title={project.title} reload={load} skip={() => setOpenEmpty(true)} />
    : <VideoEditor key={turn} project={project} locale={locale} reload={load} />
}

function ReelProgress({ job: first, title, reload, skip }: { job: VideoJob; title: string; reload: () => Promise<void>; skip: () => void }) {
  const t = useTranslations('video')
  const [job, setJob] = useState(first)
  const [error, setError] = useState<VideoErrorCode | null>(first.status === 'failed' || first.status === 'cancelled' ? first.error ?? (first.status === 'cancelled' ? 'cancelled' : 'server') : null)
  const [attempt, setAttempt] = useState(0)
  const following = error === null

  useEffect(() => {
    if (!following) return
    const leave = new AbortController()
    followJob(first.id, setJob, leave.signal).then(reload).catch((cause: unknown) => { if (!leave.signal.aborted) setError(errorCode(cause)) })
    return () => leave.abort()
  }, [following, attempt, first.id, reload])

  const retry = async () => {
    try {
      await videoApi(`jobs/${first.id}`, { method: 'POST' })
      setJob({ ...first, status: 'pending', step: '', progress: 0, error: null })
      setAttempt((before) => before + 1)
      setError(null)
    } catch (cause) {
      setError(errorCode(cause))
    }
  }
  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-md space-y-4">
        <Link href="/video" className={`inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink ${FOCUS}`}><ArrowLeft size={16} aria-hidden="true" />{t('editor.back')}</Link>
        <div>
          <h1 className="text-xl font-semibold text-ink">{t(following ? 'reel.title' : error === 'cancelled' ? 'reel.cancelled' : 'reel.failed')}</h1>
          <p className="mt-1 text-sm break-words text-ink-muted">{title}</p>
        </div>
        {following ? (
          <>
            <div>
              <div className="flex justify-between text-sm text-ink"><span role="status">{t(`steps.${job.step || 'waiting'}`)}</span><span className="tabular-nums">{job.progress}%</span></div>
              <div className="mt-2"><ProgressBar label={t('reel.title')} percent={job.progress} /></div>
            </div>
            <p className="text-sm text-ink-muted">{t('reel.text')}</p>
            <button type="button" className={SECONDARY} onClick={() => videoApi(`jobs/${first.id}`, { method: 'DELETE' }).catch((cause: unknown) => setError(errorCode(cause)))}>{t('reel.cancel')}</button>
          </>
        ) : (
          <>
            <p role="alert" className={ALERT}>{error !== 'cancelled' && `${t(`errors.${error}`)} `}{t('reel.refunded')}</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={PRIMARY} onClick={retry}>{t('reel.retry')}</button>
              <button type="button" className={SECONDARY} onClick={skip}>{t('reel.empty')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
