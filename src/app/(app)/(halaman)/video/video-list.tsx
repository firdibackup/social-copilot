'use client'

import { Copy, Film, Pencil, Plus, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type FormEvent } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import type { Locale } from '@/i18n/locale-config'
import { formatListTime, formatShortDate } from '@/lib/format'
import { errorCode, videoApi } from '@/lib/video/client'
import { VIDEO_SIZES, type VideoRatio } from '@/lib/video/doc'
import type { VideoErrorCode, VideoProjectSummary } from '@/lib/video/options'

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const PRIMARY = `inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-deep disabled:bg-zinc-200 disabled:text-zinc-500 ${FOCUS}`
const ICON = `inline-flex size-9 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink disabled:opacity-40 ${FOCUS}`
const RATIOS = Object.keys(VIDEO_SIZES) as VideoRatio[]
const open = (project: VideoProjectSummary) => project.job?.status === 'pending' || project.job?.status === 'running'

export function VideoList({ projects, now, locale }: { projects: VideoProjectSummary[] | null; now: number; locale: Locale }) {
  const t = useTranslations('video')
  const router = useRouter()
  const [ratio, setRatio] = useState<VideoRatio>('9:16')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)

  const waiting = projects?.some(open) ?? false
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => { if (!document.hidden) router.refresh() }, 5000)
    return () => clearInterval(timer)
  }, [waiting, router])

  const run = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key)
    setError(null)
    try {
      await work()
      return true
    } catch (cause) {
      setError(errorCode(cause))
      return false
    } finally {
      setBusy(null)
    }
  }
  const create = () => run('new', async () => {
    const { id } = await videoApi<{ id: string }>('projects', { method: 'POST', body: { title: t('list.newTitle', { date: formatShortDate(new Date(), locale) }), ratio } })
    router.push(`/video/${id}`)
  })
  const rename = async (event: FormEvent<HTMLFormElement>, project: VideoProjectSummary) => {
    event.preventDefault()
    const title = String(new FormData(event.currentTarget).get('title')).trim()
    if (title && title !== project.title && !(await run(project.id, () => videoApi(`projects/${project.id}`, { method: 'PATCH', body: { title } })))) return
    setRenaming(null)
    router.refresh()
  }
  const copy = async (project: VideoProjectSummary) => {
    if (await run(project.id, () => videoApi(`projects/${project.id}/copy`, { method: 'POST', body: { title: t('list.copyTitle', { title: project.title }) } }))) router.refresh()
  }
  const remove = async (project: VideoProjectSummary) => {
    if (!(await confirmDialog({ title: t('list.removeTitle', { title: project.title }), description: t('list.removeText'), confirmLabel: t('list.remove'), cancelLabel: t('list.cancel'), tone: 'danger' }))) return
    if (await run(project.id, () => videoApi(`projects/${project.id}`, { method: 'DELETE' }))) router.refresh()
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-xl">
          <h1 className="text-2xl font-semibold text-ink">{t('list.title')}</h1>
          <p className="mt-1 text-sm text-ink-muted">{t('list.description')}</p>
        </div>
        <div className="flex items-end gap-2">
          <label className="text-xs text-ink-muted">{t('list.shape')}
            <select value={ratio} onChange={(event) => setRatio(event.target.value as VideoRatio)} className={`mt-1 block h-10 rounded-lg border border-hairline bg-white px-2 text-sm text-ink ${FOCUS}`}>
              {RATIOS.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <button type="button" onClick={create} disabled={busy !== null} className={PRIMARY}><Plus size={16} aria-hidden="true" />{busy === 'new' ? t('list.creating') : t('list.new')}</button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{t(`errors.${error}`)}</p>}
      {!projects && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{t('list.loadFailed')}</p>}
      {projects?.length === 0 && (
        <div className="rounded-xl border border-hairline bg-white p-8 text-center">
          <p className="font-medium text-ink">{t('list.empty')}</p>
          <p className="mt-1 text-sm text-ink-muted">{t('list.emptyHint')}</p>
          <Link href="/boost" className={`mt-4 inline-block text-sm font-semibold text-accent-deep underline ${FOCUS}`}>{t('list.toBoost')}</Link>
        </div>
      )}

      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {projects?.map((project) => (
          <li key={project.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-hairline bg-white">
            <Link href={`/video/${project.id}`} aria-label={t('list.open', { title: project.title })} className={`relative flex aspect-[4/5] items-center justify-center bg-zinc-100 text-zinc-400 ${FOCUS}`}>
              {project.coverUrl
                // eslint-disable-next-line @next/next/no-img-element -- a signed link that changes every hour
                ? <img src={project.coverUrl} alt="" className="size-full object-contain" />
                : <Film size={28} aria-hidden="true" />}
              <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white tabular-nums">{project.ratio} · {Math.floor(project.durationMs / 60_000)}:{String(Math.round(project.durationMs / 1000) % 60).padStart(2, '0')}</span>
            </Link>
            <div className="flex flex-1 flex-col gap-1 p-3">
              {renaming === project.id ? (
                <form onSubmit={(event) => rename(event, project)} className="space-y-2">
                  { }
                  <input name="title" autoFocus defaultValue={project.title} maxLength={120} aria-label={t('list.renameLabel')} onKeyDown={(event) => { if (event.key === 'Escape') setRenaming(null) }} className={`h-9 w-full rounded-lg border border-hairline px-2 text-sm ${FOCUS}`} />
                  <div className="flex gap-3 text-sm font-semibold"><button className={`text-accent-deep ${FOCUS}`}>{t('list.save')}</button><button type="button" onClick={() => setRenaming(null)} className={`text-ink-muted ${FOCUS}`}>{t('list.cancel')}</button></div>
                </form>
              ) : <p className="line-clamp-2 text-sm font-medium break-words text-ink">{project.title}</p>}
              <p className="text-xs text-ink-muted" role={open(project) ? 'status' : undefined}>
                {open(project) && project.job ? t('list.making', { step: t(`steps.${project.job.step || 'waiting'}`), percent: project.job.progress })
                  : project.job?.status === 'failed' ? t('list.failed', { reason: t(`errors.${project.job.error ?? 'server'}`) })
                    : t('list.changed', { time: formatListTime(new Date(project.updatedAt), new Date(now), locale) })}
              </p>
              <div className="-mb-1 -ml-2 mt-auto flex pt-1">
                <button type="button" title={t('list.rename')} aria-label={`${t('list.rename')}: ${project.title}`} onClick={() => setRenaming(project.id)} disabled={busy !== null} className={ICON}><Pencil size={16} aria-hidden="true" /></button>
                <button type="button" title={t('list.copy')} aria-label={`${t('list.copy')}: ${project.title}`} onClick={() => copy(project)} disabled={busy !== null} className={ICON}><Copy size={16} aria-hidden="true" /></button>
                <button type="button" title={t('list.remove')} aria-label={`${t('list.remove')}: ${project.title}`} onClick={() => remove(project)} disabled={busy !== null} className={ICON}><Trash2 size={16} aria-hidden="true" /></button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
