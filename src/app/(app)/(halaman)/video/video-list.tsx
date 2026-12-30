'use client'

import { Copy, EllipsisVertical, Film, Flame, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import type { Locale } from '@/i18n/locale-config'
import { formatListTime, formatShortDate, formatShortDateTime, slotLabel } from '@/lib/format'
import { errorCode, videoApi } from '@/lib/video/client'
import type { VideoRatio } from '@/lib/video/doc'
import { FINAL_ERRORS, type ProjectPost, type VideoErrorCode, type VideoProjectSummary } from '@/lib/video/options'
import { videoBadge, type VideoBadge } from './badge'
import { NewVideo } from './new-video'

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
const PRIMARY = `inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-deep lg:h-10 disabled:bg-zinc-200 disabled:text-zinc-500 ${FOCUS}`
const ALERT = 'rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800'
const cx = (...parts: (string | false)[]) => parts.filter(Boolean).join(' ')
const BADGE: Record<Exclude<VideoBadge, 'making'>, string> = {
  failed: 'bg-red-50 text-red-800', approve: 'bg-amber-100 text-amber-900', scheduled: 'bg-mint text-mint-ink', published: 'bg-mint text-mint-ink', postFailed: 'bg-red-50 text-red-800', stale: 'bg-amber-100 text-amber-900', ready: 'bg-mint text-mint-ink',
}

/** `reels`: may have a Reels made from a story. Without it nothing here speaks of that, and an empty video is the way to start. */
export function VideoList({ projects, reels, now, locale }: { projects: VideoProjectSummary[] | null; reels: boolean; now: number; locale: Locale }) {
  const t = useTranslations('video')
  const router = useRouter()
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  // Next keeps this page alive behind the editor. A modal left open here would block every click there.
  useLayoutEffect(() => () => setCreating(false), [])

  const waiting = projects?.some((project) => videoBadge(project) === 'making') ?? false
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
  const create = (ratio: VideoRatio) => run('new', async () => {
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
    // Asked anew: this list may be older than a schedule made in another tab.
    const found: { post?: ProjectPost | null } = {}
    if (!(await run(project.id, async () => { Object.assign(found, await videoApi(`projects/${project.id}/post`)) }))) return
    const { post } = found
    if (post?.status === 'publishing') return setError('post_publishing')
    const planned = post?.status === 'scheduled' && post.scheduledAt
    const description = planned ? t('list.removeScheduled', { when: slotLabel(new Date(planned), new Date(), locale) })
      : t(post?.status === 'published' ? 'list.removePublished' : post ? 'list.removeKept' : 'list.removeText')
    if (!(await confirmDialog({ title: t('list.removeTitle', { title: project.title }), description, confirmLabel: t(planned ? 'list.removeBoth' : 'list.remove'), cancelLabel: t('list.cancel'), tone: 'danger' }))) return
    if (await run(project.id, () => videoApi(`projects/${project.id}`, { method: 'DELETE' }))) router.refresh()
  }

  const retry = async (project: VideoProjectSummary) => {
    const { job } = project
    if (job && await run(project.id, () => job.kind === 'render' ? videoApi(`projects/${project.id}/render`, { method: 'POST', body: {} }) : videoApi(`jobs/${job.id}`, { method: 'POST' }))) router.refresh()
  }

  const toBoost = (shape: string) => <Link href="/boost" className={cx(PRIMARY, shape)}><Flame size={16} aria-hidden="true" />{t('list.toBoost')}</Link>
  const start = (shape = '') => <button type="button" onClick={() => { setError(null); setCreating(true) }} aria-haspopup="dialog" className={cx(PRIMARY, shape)}><Plus size={16} aria-hidden="true" />{t('list.new')}</button>
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-xl">
          <h1 className="text-2xl font-semibold text-ink">{t('list.title')}</h1>
          <p className="mt-1 text-sm text-ink-muted">{t(reels ? 'halaman.list.description' : 'halaman.list.descriptionOwn')}</p>
        </div>
        {/* An empty video is easier to build up on a wide screen; on a phone a story's Reels comes first, for who may have one. */}
        {(reels || !!projects?.length) && start(reels ? 'max-lg:hidden' : 'w-full sm:w-auto')}
        {reels && !!projects?.length && toBoost('w-full sm:w-auto lg:hidden')}
      </header>

      {error && !creating && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      {!projects && <p role="alert" className={ALERT}>{t('list.loadFailed')}</p>}
      {projects?.length === 0 && (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-hairline bg-white px-6 py-12 text-center">
          <Film size={32} aria-hidden="true" className="text-accent" />
          <p className="mt-3 text-base font-semibold text-ink">{t('list.empty')}</p>
          <p className="mt-1 max-w-sm text-sm text-ink-muted">{reels ? <>{t('halaman.list.emptyHint')}<span className="max-lg:hidden"> {t('halaman.list.emptyHintBlank')}</span></> : t('halaman.list.emptyHintOwn')}</p>
          {reels ? toBoost('mt-4') : start('mt-4')}
        </div>
      )}

      <ul className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {projects?.map((project) => {
          const badge = videoBadge(project)
          const broken = project.job?.status === 'failed'
          const making = badge === 'making'
          const when = project.post?.scheduledAt && (badge === 'scheduled' || badge === 'published') ? formatShortDateTime(new Date(project.post.scheduledAt), locale) : null
          return (
            <li key={project.id} className="relative min-w-0">
              <Link href={`/video/${project.id}`} aria-label={t('list.open', { title: project.title })} className={cx('relative flex aspect-[9/16] items-center justify-center overflow-hidden rounded-xl border border-hairline bg-zinc-100 text-zinc-400 hover:border-zinc-300', FOCUS)}>
                {project.coverUrl
                  // eslint-disable-next-line @next/next/no-img-element -- a signed link that changes every hour
                  ? <img src={project.coverUrl} alt="" className={cx('size-full object-contain', making && 'opacity-30')} />
                  : !making && <Film size={28} aria-hidden="true" />}
                {making && (
                  <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/70 p-3 text-center text-ink">
                    <span role="status" className="text-sm font-semibold">{t(`steps.${project.job!.step || 'waiting'}`)}</span>
                    <span aria-hidden="true" className="h-1.5 w-full max-w-28 overflow-hidden rounded-full bg-zinc-200"><span className="block h-full rounded-full bg-accent" style={{ width: `${project.job!.progress}%` }} /></span>
                    <span className="text-xs tabular-nums">{project.job!.progress}%</span>
                  </span>
                )}
                {!making && project.durationMs > 0 && <span className="absolute right-2 bottom-2 rounded bg-black/70 px-1.5 py-0.5 text-xs text-white tabular-nums">{project.ratio} · {Math.floor(project.durationMs / 60_000)}:{String(Math.floor(project.durationMs / 1000) % 60).padStart(2, '0')}</span>}
                {badge && !making && <span className={cx('absolute top-2 left-2 rounded-full px-2.5 py-1 text-xs font-semibold', BADGE[badge])}>{t(`halaman.list.badge.${badge}`)}</span>}
              </Link>
              <div className="mt-2 flex items-start gap-1">
                <div className="min-w-0 flex-1">
                  {renaming === project.id ? (
                    <form onSubmit={(event) => rename(event, project)} className="space-y-2">
                      <input name="title" autoFocus onFocus={(event) => event.currentTarget.select()} defaultValue={project.title} maxLength={120} aria-label={t('list.renameLabel')} onKeyDown={(event) => { if (event.key === 'Escape') setRenaming(null) }} className={cx('h-11 w-full rounded-lg border border-hairline px-2 text-base lg:h-9 lg:text-sm', FOCUS)} />
                      <div className="flex gap-4 text-sm font-semibold"><button disabled={busy !== null} className={cx('min-h-11 text-accent-deep lg:min-h-8', FOCUS)}>{t('list.save')}</button><button type="button" onClick={() => setRenaming(null)} className={cx('min-h-11 text-ink-muted lg:min-h-8', FOCUS)}>{t('list.cancel')}</button></div>
                    </form>
                  ) : <p className="line-clamp-2 text-sm font-medium break-words text-ink">{project.title}</p>}
                  <p className="mt-0.5 text-xs text-ink-muted">{when ?? t('list.changed', { time: formatListTime(new Date(project.updatedAt), new Date(now), locale) })}</p>
                  {badge === 'scheduled' && project.file === 'stale' && <p className="mt-0.5 text-xs text-amber-800">{t('halaman.list.notInPost')}</p>}
                  {broken && (
                    <>
                      <p className="mt-1 text-xs text-red-800">{t(`errors.${project.job!.error ?? 'server'}`)}</p>
                      {(reels || project.job!.kind === 'render') && !FINAL_ERRORS.includes(project.job!.error ?? 'server') && <button type="button" disabled={busy !== null} onClick={() => void retry(project)} aria-label={`${t('reel.retry')}: ${project.title}`} className={cx('mt-1 min-h-11 text-sm font-semibold text-accent-deep hover:underline disabled:opacity-50 lg:min-h-8', FOCUS)}>{t('reel.retry')}</button>}
                    </>
                  )}
                </div>
                <CardMenu label={t('halaman.list.more', { title: project.title })} disabled={busy !== null} items={[
                  { icon: Pencil, text: t('list.rename'), run: () => setRenaming(project.id) },
                  ...(making ? [] : [{ icon: Copy, text: t('list.copy'), run: () => void copy(project) }]),
                  { icon: Trash2, text: t('list.remove'), run: () => void remove(project), danger: true },
                ]} />
              </div>
            </li>
          )
        })}
      </ul>
      {creating && <NewVideo busy={busy === 'new'} failure={error && t(`errors.${error}`)} onStart={(ratio) => void create(ratio)} onClose={() => { setCreating(false); setError(null) }} />}
    </div>
  )
}

function CardMenu({ label, items, disabled }: { label: string; disabled: boolean; items: { icon: LucideIcon; text: string; run: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) list.current?.querySelector('button')?.focus() }, [open])
  const close = () => { setOpen(false); button.current?.focus() }
  const walk = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') return close()
    if (event.key === 'Tab') return setOpen(false)
    const all = [...event.currentTarget.querySelectorAll('button')]
    const at = all.indexOf(document.activeElement as HTMLButtonElement)
    const next = { ArrowDown: at + 1, ArrowUp: at - 1 + all.length, Home: 0, End: all.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    all[next % all.length].focus()
  }
  return (
    <div className="relative -mr-1 shrink-0">
      <button ref={button} type="button" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}
        className={cx('inline-flex size-11 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink disabled:opacity-40 lg:size-9', FOCUS)}><EllipsisVertical size={18} aria-hidden="true" /></button>
      {open && (
        <>
          <div aria-hidden="true" className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div ref={list} role="menu" aria-label={label} onKeyDown={walk} className="absolute right-0 bottom-full z-20 mb-1 w-44 rounded-xl border border-hairline bg-white p-1 shadow-lg">
            {items.map(({ icon: Icon, text, run, danger }) => (
              <button key={text} type="button" role="menuitem" onClick={() => { close(); run() }} className={cx('flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm font-medium hover:bg-zinc-100 lg:min-h-9', FOCUS, danger ? 'text-red-700' : 'text-ink')}>
                <Icon size={16} aria-hidden="true" />{text}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
