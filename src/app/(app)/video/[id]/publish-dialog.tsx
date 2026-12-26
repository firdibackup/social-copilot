'use client'

import { Download, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { showUpgradeDialog } from '@/components/upgrade-dialog'
import type { Locale } from '@/i18n/locale-config'
import { CAPTION_MAX_LENGTH } from '@/lib/caption'
import { MIN_LEAD_MS, suggestedSlot, toWibInput } from '@/lib/format'
import { errorCode, followJob, videoApi } from '@/lib/video/client'
import { creditLines } from '@/lib/video/compose'
import type { VideoDoc } from '@/lib/video/doc'
import type { VideoErrorCode, VideoJob, VideoProjectDetail } from '@/lib/video/options'
import { ALERT, clock, cx, FIELD, FOCUS, IconButton, PRIMARY, SECONDARY } from './controls'

interface Props { project: VideoProjectDetail; doc: VideoDoc; revision: number; coverAtMs: number; locale: Locale; flush: () => Promise<boolean>; close: () => void }

/** Makes the file, then hands it to the owner: download, a draft, or a planned reel. Nothing is published from here at once. */
export function PublishDialog({ project, doc, revision, coverAtMs, locale, flush, close }: Props) {
  const t = useTranslations('video')
  const router = useRouter()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [render, setRender] = useState(project.render)
  const [job, setJob] = useState<VideoJob | null>(project.jobs.find((one) => one.kind === 'render' && (one.status === 'pending' || one.status === 'running')) ?? null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [caption, setCaption] = useState(project.caption)
  const [now] = useState(() => new Date())
  const [at, setAt] = useState(() => suggestedSlot(now, locale).value)
  const [posting, setPosting] = useState(false)
  const [posted, setPosted] = useState<'drafted' | 'scheduled' | null>(null)
  const credits = creditLines(doc)
  const jobId = job?.id ?? null

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    if (!jobId) return
    const leave = new AbortController()
    followJob(jobId, setJob, leave.signal)
      .then(() => videoApi<{ project: VideoProjectDetail }>(`projects/${project.id}`, { signal: leave.signal }))
      .then((answer) => { setRender(answer.project.render); setJob(null) })
      .catch((cause: unknown) => { if (!leave.signal.aborted) { setError(errorCode(cause)); setJob(null) } })
    return () => leave.abort()
  }, [jobId, project.id])

  const make = async () => {
    setStarting(true)
    setError(null)
    setPosted(null)
    try {
      if (!await flush()) return setError('conflict')
      const answer = await videoApi<{ jobId: string }>(`projects/${project.id}/render`, { method: 'POST', body: { coverAtMs: Math.round(coverAtMs) } })
      setJob({ id: answer.jobId, kind: 'render', status: 'pending', step: '', progress: 0, error: null, projectId: project.id, assetId: null, result: null, createdAt: '' })
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setStarting(false)
    }
  }
  const post = async (when: string | null) => {
    setPosting(true)
    setError(null)
    setPosted(null)
    try {
      await videoApi(`projects/${project.id}/post`, { method: 'POST', body: { caption, ...(when !== null && { at: when }) } })
      setPosted(when === null ? 'drafted' : 'scheduled')
    } catch (cause) {
      const code = errorCode(cause)
      setError(code)
      if (code === 'trial') void showUpgradeDialog(router.push)
    } finally {
      setPosting(false)
    }
  }
  const old = render !== null && render.revision !== revision
  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} onClose={close} onCancel={close} className="m-auto w-[min(100vw-2rem,30rem)] rounded-2xl bg-white p-0 text-ink shadow-xl backdrop:bg-black/40">
      <div className="flex items-center justify-between border-b border-hairline px-5 py-3">
        <h2 id={`${id}-title`} className="text-base font-semibold">{t('finish.title')}</h2>
        <IconButton icon={X} label={t('finish.close')} onClick={() => dialog.current?.close()} />
      </div>
      <div className="space-y-4 px-5 py-4">
        {render && !job && (
          <>
            <video key={render.url} src={render.url} poster={render.coverUrl} controls playsInline preload="none" className="mx-auto max-h-72 rounded-lg bg-black" />
            <p className="text-center text-sm text-ink">{t('finish.ready', { seconds: Math.round(render.durationMs / 1000), size: (render.bytes / 1024 / 1024).toFixed(1) })}</p>
            {old && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{t('finish.old')}</p>}
          </>
        )}
        {job ? (
          <div className="space-y-3">
            <p role="status" className="text-sm">{t('finish.working', { step: t(`steps.${job.step || 'waiting'}`), percent: job.progress })}</p>
            <progress max={100} value={job.progress} aria-label={t('finish.title')} className="h-2 w-full accent-accent" />
            <button type="button" className={SECONDARY} onClick={() => videoApi(`jobs/${job.id}`, { method: 'DELETE' }).catch((cause: unknown) => setError(errorCode(cause)))}>{t('finish.cancel')}</button>
          </div>
        ) : (
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={starting} onClick={make} className={cx(render && !old ? SECONDARY : PRIMARY, 'flex-1')}>{t(render ? 'finish.again' : 'finish.make')}</button>
              {render && <a href={`${render.url}${render.url.includes('?') ? '&' : '?'}download=${encodeURIComponent(`${project.title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'video'}.mp4`)}`} className={cx(old ? SECONDARY : PRIMARY, 'flex-1')}><Download size={16} aria-hidden="true" />{t('finish.download')}</a>}
            </div>
            <p className="text-xs text-ink-muted">{t('finish.cover', { time: clock(coverAtMs, true) })}. {t('finish.free')}</p>
          </div>
        )}
        {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
        {render && !job && (
          <div className="space-y-3 border-t border-hairline pt-4">
            <label htmlFor={`${id}-caption`} className="block text-sm font-semibold">{t('finish.caption')}</label>
            <textarea id={`${id}-caption`} rows={6} maxLength={CAPTION_MAX_LENGTH} value={caption} onChange={(event) => setCaption(event.target.value)}
              onBlur={() => { if (caption !== project.caption) void videoApi(`projects/${project.id}`, { method: 'PATCH', body: { caption } }).catch((cause: unknown) => setError(errorCode(cause))) }} className={cx(FIELD, 'py-2')} />
            {credits.some((line) => !caption.includes(line)) && (
              <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => setCaption([caption.trimEnd(), credits.filter((line) => !caption.includes(line)).join('\n')].filter(Boolean).join('\n\n'))}>{t('finish.credits')}</button>
            )}
            <p className="text-xs text-ink-muted">{t('finish.rights')}</p>
            <div>
              <label htmlFor={`${id}-at`} className="mb-1 block text-xs text-ink-muted">{t('finish.at')}</label>
              <input id={`${id}-at`} type="datetime-local" value={at} min={toWibInput(new Date(now.getTime() + MIN_LEAD_MS))} onChange={(event) => setAt(event.target.value)} className={cx(FIELD, 'h-10')} />
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={posting} className={cx(SECONDARY, 'flex-1')} onClick={() => void post(null)}>{t('finish.draft')}</button>
              <button type="button" disabled={posting || old || !at} className={cx(PRIMARY, 'flex-1')} onClick={() => void post(at)}>{t('finish.schedule')}</button>
            </div>
            {posted && <p role="status" className="text-sm">{t(`finish.${posted}`)} <Link href="/kalender" className={cx('font-semibold text-accent-deep underline', FOCUS)}>{t('finish.calendar')}</Link></p>}
          </div>
        )}
      </div>
    </dialog>
  )
}
