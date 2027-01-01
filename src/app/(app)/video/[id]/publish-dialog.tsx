'use client'

import { CalendarClock, CircleAlert, CircleCheck, Download, GalleryVerticalEnd, ImageIcon, X } from 'lucide-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { formatShortDateTime } from '@/lib/format'
import { isCurrent } from '@/lib/video/doc-key'
import type { VideoRender } from '@/lib/video/options'
import { clock, cx, FOCUS, IconButton, Note, PRIMARY, ProgressBar, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { BlockNote, CoverFrame, CoverSlider, ExportPrice, MadeCover, useCoverAt, useExportBlock, useExportTerms } from './finish-parts'
import { CoverDownload } from './panel-cover'
import { SchedulePost } from './schedule-post'

const TALL = 'h-11'

/** Always there: while its dialog is closed it says when the file is ready, and it keeps the caption that was typed. */
export function PublishDialog() {
  const { project, render: { job, error }, finishAt } = useEditor()
  const [caption, setCaption] = useState(project.caption)
  const [last, setLast] = useState(job)
  const [news, setNews] = useState<News | null>(null)
  if (last !== job) {
    setLast(job)
    if (Boolean(last) !== Boolean(job)) setNews(job || error === 'cancelled' ? null : error ? 'failed' : last?.plan ? 'planned' : 'done')
  }
  if (finishAt === null) return news && <RenderNews news={news} gone={() => setNews(null)} />
  if (news) setNews(null)
  return <FinishDialog caption={caption} setCaption={setCaption} />
}

/** The file is there, it became a post, or it didn't work out. */
type News = 'done' | 'planned' | 'failed'

function RenderNews({ news, gone }: { news: News; gone: () => void }) {
  const t = useTranslations('video')
  const { openFinish } = useEditor()
  const act = cx('inline-flex h-11 items-center rounded-lg px-3 font-semibold underline underline-offset-4 hover:bg-[#fff]/10', FOCUS)
  return (
    <div role="status" className="fixed bottom-20 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-xl bg-[#171827] py-1.5 pr-1.5 pl-4 text-sm font-medium text-white shadow-lg">
      <span className="mr-2">{t(`halaman.finish.${news === 'done' ? 'doneTitle' : news === 'planned' ? 'plannedTitle' : 'failedTitle'}`)}</span>
      {news === 'planned' ? <Link href="/kalender?tampilan=daftar" className={act}>{t('finish.calendar')}</Link>
        : <button type="button" onClick={() => openFinish()} className={act}>{t('halaman.finish.see')}</button>}
      <IconButton icon={X} label={t('finish.close')} onClick={gone} className="size-11 text-white hover:bg-[#fff]/10" />
    </div>
  )
}

/** Jadwalkan plans the post at once, whether its file is there or not; Ekspor makes the file and hands it over. */
function FinishDialog({ caption, setCaption }: { caption: string; setCaption: (caption: string) => void }) {
  const { doc, revision, save, finishGoal, closeFinish: close, render: { file, job, starting, error } } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman')
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [goal, setGoal] = useState(finishGoal)
  const [recover, setRecover] = useState(false)
  useEffect(() => { dialog.current?.showModal() }, [])
  const making = Boolean(job || starting)
  // Undoing the last change brings the finished file back: what counts is what is in the video, not how often it was saved.
  const changed = useMemo(() => file !== null && !isCurrent(file, { revision: save.state === 'saved' ? revision : -1, doc }), [file, revision, save.state, doc])
  const current = file && !changed && !making ? file : null
  const ready = current && !recover && (!error || error === 'cancelled')
  const title = goal === 'schedule' ? h('schedule.title') : making ? h('finish.making') : t('finish.title')
  // The button that led to the next step is gone, and the keyboard with it.
  useEffect(() => { if (!dialog.current?.contains(document.activeElement)) heading.current?.focus() }, [title, ready])
  // React passes the close of the TikTok dialog inside on to this one, which stays open.
  return (
    <dialog ref={dialog} aria-labelledby={id} onClose={(event) => { if (event.target === event.currentTarget) close() }} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      className={cx('m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-hairline bg-white p-0 text-ink shadow-xl backdrop:bg-[rgb(20_21_31/0.36)] backdrop:backdrop-blur-[3px]', goal === 'schedule' ? 'max-w-[704px]' : 'max-w-[624px]')}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-hairline bg-white py-2 pr-2 pl-5">
        <h2 ref={heading} id={id} tabIndex={-1} className="text-base font-semibold outline-none">{title}</h2>
        <IconButton icon={X} label={t('finish.close')} onClick={() => dialog.current?.close()} className="size-11" />
      </div>
      {goal === 'schedule' ? <SchedulePost file={current} caption={caption} setCaption={setCaption} />
        : <Finish toSchedule={() => setGoal('schedule')} changed={changed} ready={Boolean(ready)} recover={recover} setRecover={setRecover} />}
    </dialog>
  )
}

const Columns = ({ picture, children }: { picture: ReactNode; children: ReactNode }) => (
  <div className="grid gap-5 p-5 sm:grid-cols-[200px_minmax(0,1fr)]">
    <div className="mx-auto w-full max-w-[200px] max-sm:max-w-[150px]">{picture}</div>
    <div className="min-w-0 space-y-4">{children}</div>
  </div>
)

interface FinishProps { toSchedule: () => void; changed: boolean; ready: boolean; recover: boolean; setRecover: (recover: boolean) => void }

function Finish({ toSchedule, changed, ready, recover, setRecover }: FinishProps) {
  const { locale, project, cover, closeFinish, openPanel, render: { file, job, starting, error, make, cancel } } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.finish')
  const at = useCoverAt()
  const [stopping, setStopping] = useState(false)
  const making = Boolean(job || starting)
  const terms = useExportTerms(!making)
  const block = useExportBlock(terms)
  const start = () => {
    setRecover(false)
    setStopping(false)
    void make(at.coverAtMs)
  }
  const toCover = () => { closeFinish(); openPanel('cover') }
  const plain = cx('inline-flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold text-accent-deep hover:bg-accent-soft', FOCUS)
  const picture = cover ? <MadeCover url={cover.url} /> : <CoverFrame />

  if (making) {
    const step = t(`steps.${job?.step || 'waiting'}`)
    const running = job?.status === 'running'
    return (
      <Columns picture={picture}>
        {/* The step is read out when it changes, the percentage is not. */}
        <div className="flex justify-between gap-3 text-sm font-semibold"><p role="status">{step}</p>{running && <span className="tabular-nums">{job.progress}%</span>}</div>
        {running ? <ProgressBar label={h('making')} percent={job.progress} /> : <div aria-hidden="true" className="h-2 animate-pulse rounded-full bg-accent/25 motion-reduce:animate-none" />}
        <p className="text-sm text-ink-muted">{h('mayClose')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={!job} className={cx(PRIMARY, TALL)} onClick={toSchedule}><CalendarClock size={16} aria-hidden="true" />{h('scheduleNow')}</button>
          <button type="button" disabled={!job || stopping} className={cx(SECONDARY, TALL)} onClick={() => { setStopping(true); void cancel().finally(() => setStopping(false)) }}>{stopping ? h('cancelling') : t('finish.cancel')}</button>
        </div>
      </Columns>
    )
  }
  if (file && ready) {
    return (
      <Columns picture={<video key={file.url} src={file.url} poster={cover?.url ?? file.coverUrl} controls playsInline preload="none" aria-label={h('doneTitle')} className="w-full rounded-lg bg-black" style={{ aspectRatio: `${file.width} / ${file.height}` }} />}>
        <div>
          <p className="flex items-center gap-2 font-semibold"><CircleCheck size={18} className="shrink-0 text-mint-ink" aria-hidden="true" />{h('doneTitle')}</p>
          <p className="mt-1 text-sm text-ink-muted">{h('doneText')}</p>
          <Size file={file} />
          {terms?.trial?.deleteAt && <p className="mt-1 text-xs text-ink-muted">{h('deleteAt', { date: formatShortDateTime(new Date(terms.trial.deleteAt), locale) })}</p>}
        </div>
        <div className="grid gap-2">
          <DownloadLink file={file} title={project.title} main />
          <button type="button" className={cx(SECONDARY, TALL)} onClick={toSchedule}><CalendarClock size={16} aria-hidden="true" />{t('halaman.schedule.title')}</button>
          {cover && <CoverDownload cover={cover} title={project.title} className={cx(SECONDARY, TALL)} full />}
          <button type="button" className={plain} onClick={toCover}><GalleryVerticalEnd size={16} aria-hidden="true" />{h(cover ? 'editCover' : 'makeCover')}</button>
          {!cover && <button type="button" className={plain} onClick={() => setRecover(true)}><ImageIcon size={16} aria-hidden="true" />{h('changeCover')}</button>}
        </div>
      </Columns>
    )
  }
  return (
    <Columns picture={picture}>
      {block !== 'short' && block !== 'spent' && (
        <div>
          {cover ? <p className="text-sm text-ink-muted">{h('coverMade')}</p> : <CoverSlider at={at} />}
          <button type="button" className={cx(plain, '-ml-2 px-2')} onClick={toCover}><GalleryVerticalEnd size={16} aria-hidden="true" />{h(cover ? 'editCover' : 'makeCover')}</button>
        </div>
      )}
      {block ? <BlockNote block={block} terms={terms} />
        : error && error !== 'cancelled' ? <Note tone="bad" icon={CircleAlert} title={h('failedTitle')} text={`${t(`errors.${error}`)} ${h('safe')}`} />
          : error === 'cancelled' ? <Note title={h('cancelled')} text={h('safe')} />
            : changed && <Note tone="warn" icon={CircleAlert} title={h('staleTitle')} text={t('finish.old')} />}
      <div className="grid gap-2">
        <button type="button" disabled={block !== null} onClick={start} className={cx(PRIMARY, TALL)}>{t(file || error ? 'finish.again' : 'finish.make')}</button>
        {file && <DownloadLink file={file} title={project.title} old={changed} />}
        {recover && <button type="button" onClick={() => setRecover(false)} className={cx(SECONDARY, TALL)}>{h('keepFile')}</button>}
      </div>
      {terms && block !== 'lacking' && block !== 'spent' && <ExportPrice terms={terms} />}
    </Columns>
  )
}

function Size({ file }: { file: VideoRender }) {
  const { locale } = useEditor()
  const t = useTranslations('video.halaman.finish')
  const mb = (file.bytes / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })
  return <p className="mt-1 text-xs text-ink-muted tabular-nums">{t('size', { length: clock(file.durationMs), width: file.width, height: file.height, size: mb })}</p>
}

function DownloadLink({ file, title, old, main }: { file: VideoRender; title: string; old?: boolean; main?: boolean }) {
  const t = useTranslations('video')
  const name = `${title.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'video'}.mp4`
  return <a href={`${file.url}${file.url.includes('?') ? '&' : '?'}download=${encodeURIComponent(name)}`} className={cx(main ? PRIMARY : SECONDARY, TALL)}><Download size={16} aria-hidden="true" />{t(old ? 'halaman.finish.downloadOld' : 'finish.download')}</a>
}
