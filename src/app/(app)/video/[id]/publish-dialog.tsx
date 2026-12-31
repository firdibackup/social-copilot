'use client'

import { CalendarClock, Check, CircleAlert, CircleCheck, Coins, Download, GalleryVerticalEnd, ImageIcon, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { showUpgradeDialog, UPGRADE_HREF } from '@/components/upgrade-dialog'
import { formatShortDateTime } from '@/lib/format'
import { videoApi } from '@/lib/video/client'
import { VIDEO_SIZES } from '@/lib/video/doc'
import { isCurrent } from '@/lib/video/doc-key'
import type { ExportTerms, VideoRender } from '@/lib/video/options'
import { clock, cx, FOCUS, IconButton, Note, PRIMARY, ProgressBar, SECONDARY, Slider } from './controls'
import { useEditor, type FinishGoal } from './editor-context'
import { CoverDownload } from './panel-cover'
import { Posted, SchedulePost, type Outcome } from './schedule-post'

const TALL = 'h-11'
/** Reels takes nothing shorter; the server checks the same. */
const MIN_MS = 3000
const FRAME_MS = 1000 / 30

/** Always there: while its dialog is closed it says when the file is ready, and it keeps the caption that was typed. */
export function PublishDialog() {
  const { project, render: { job, error }, finishAt } = useEditor()
  const [caption, setCaption] = useState(project.caption)
  const [working, setWorking] = useState(job !== null)
  const [news, setNews] = useState<'done' | 'failed' | null>(null)
  if (working !== (job !== null)) {
    setWorking(job !== null)
    setNews(job || error === 'cancelled' ? null : error ? 'failed' : 'done')
  }
  if (finishAt === null) return news && <RenderNews news={news} gone={() => setNews(null)} />
  if (news) setNews(null)
  return <FinishDialog caption={caption} setCaption={setCaption} />
}

function RenderNews({ news, gone }: { news: 'done' | 'failed'; gone: () => void }) {
  const t = useTranslations('video')
  const { openFinish, finishGoal } = useEditor()
  return (
    <div role="status" className="fixed bottom-20 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-xl bg-[#171827] py-1.5 pr-1.5 pl-4 text-sm font-medium text-white shadow-lg">
      <span className="mr-2">{t(`halaman.finish.${news === 'done' ? 'doneTitle' : 'failedTitle'}`)}</span>
      <button type="button" onClick={() => openFinish()} className={cx('h-11 rounded-lg px-3 font-semibold underline underline-offset-4 hover:bg-[#fff]/10', FOCUS)}>{t(news === 'done' && finishGoal === 'schedule' ? 'editor.schedule' : 'halaman.finish.see')}</button>
      <IconButton icon={X} label={t('finish.close')} onClick={gone} className="size-11 text-white hover:bg-[#fff]/10" />
    </div>
  )
}

/** Makes the file, then hands it to the owner: onto the schedule, or as a download. Nothing goes out before they press for it. */
function FinishDialog({ caption, setCaption }: { caption: string; setCaption: (caption: string) => void }) {
  const { doc, revision, save, cover, finishGoal, closeFinish: close, render: { file, job, starting, error } } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman')
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [goal, setGoal] = useState(finishGoal)
  const [recover, setRecover] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const making = Boolean(job || starting)
  // Undoing the last change brings the finished file back: what counts is what is in the video, not how often it was saved.
  const changed = useMemo(() => file !== null && !isCurrent(file, { revision: save.state === 'saved' ? revision : -1, doc }), [file, revision, save.state, doc])
  const ready = file && !changed && !making && !recover && (!error || error === 'cancelled') ? file : null
  const title = outcome ? h(`schedule.${outcome.kind}`) : making ? h('finish.making') : goal === 'schedule' ? h('schedule.title') : t('finish.title')
  const leave = () => dialog.current?.close()
  // The button that led to the next step is gone, and the keyboard with it.
  useEffect(() => { if (!dialog.current?.contains(document.activeElement)) heading.current?.focus() }, [title, ready])
  // React passes the close of the TikTok dialog inside on to this one, which stays open.
  return (
    <dialog ref={dialog} aria-labelledby={id} onClose={(event) => { if (event.target === event.currentTarget) close() }} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      className={cx('m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-hairline bg-white p-0 text-ink shadow-xl backdrop:bg-[rgb(20_21_31/0.36)] backdrop:backdrop-blur-[3px]', goal === 'schedule' && !outcome ? 'max-w-[704px]' : 'max-w-[624px]')}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-hairline bg-white py-2 pr-2 pl-5">
        <h2 ref={heading} id={id} tabIndex={-1} className="text-base font-semibold outline-none">{title}</h2>
        <div className="flex min-w-0 items-center gap-2">
          {goal === 'schedule' && !outcome && <Steps at={ready ? 1 : 0} />}
          <IconButton icon={X} label={t('finish.close')} onClick={leave} className="size-11" />
        </div>
      </div>
      {outcome ? <Posted outcome={outcome} leave={leave} />
        : goal === 'schedule' && ready ? (
          <SchedulePost file={ready} caption={caption} setCaption={setCaption} toFile={() => setGoal('download')} done={setOutcome}
            picture={cover ? <MadeCover url={cover.url} /> : (
              // eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour
              <img src={ready.coverUrl} alt={h('finish.cover')} className="w-full rounded-lg bg-black" style={{ aspectRatio: `${ready.width} / ${ready.height}` }} />
            )} />
        ) : <Finish goal={goal} toSchedule={() => setGoal('schedule')} leave={leave} changed={changed} ready={ready !== null} recover={recover} setRecover={setRecover} />}
    </dialog>
  )
}

/** The two steps from an edited video to a planned post. */
function Steps({ at }: { at: 0 | 1 }) {
  const t = useTranslations('video.halaman.schedule')
  return (
    <ol className="flex items-center gap-2 text-xs font-medium max-sm:hidden">
      {(['stepMake', 'stepSchedule'] as const).map((step, index) => (
        <li key={step} aria-current={index === at ? 'step' : undefined} className={cx('flex items-center gap-1.5', index === at ? 'text-accent-deep' : 'text-ink-muted')}>
          <span aria-hidden="true" className={cx('flex size-5 items-center justify-center rounded-full text-[11px] tabular-nums', index === at ? 'bg-accent text-[#fff]' : 'bg-zinc-100')}>{index < at ? <Check size={12} /> : index + 1}</span>
          {t(step)}
        </li>
      ))}
    </ol>
  )
}

const Columns = ({ picture, children }: { picture: ReactNode; children: ReactNode }) => (
  <div className="grid gap-5 p-5 sm:grid-cols-[200px_minmax(0,1fr)]">
    <div className="mx-auto w-full max-w-[200px] max-sm:max-w-[150px]">{picture}</div>
    <div className="min-w-0 space-y-4">{children}</div>
  </div>
)

interface FinishProps { goal: FinishGoal; toSchedule: () => void; leave: () => void; changed: boolean; ready: boolean; recover: boolean; setRecover: (recover: boolean) => void }

function Finish({ goal, toSchedule, leave, changed, ready, recover, setRecover }: FinishProps) {
  const { locale, project, total, finishAt, seek, cover, closeFinish, openPanel, render: { file, job, starting, error, make, cancel } } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.finish')
  const last = Math.max(0, total - FRAME_MS)
  const [coverAtMs, setCoverAtMs] = useState(Math.min(finishAt ?? 0, last))
  const [stopping, setStopping] = useState(false)
  const router = useRouter()
  const [terms, setTerms] = useState<ExportTerms | null>(null)
  const making = Boolean(job || starting)
  useEffect(() => {
    if (making) return
    let current = true
    // Without an answer the button stays on; the server checks the balance anyway.
    videoApi<ExportTerms>(`projects/${project.id}/render`).then((now) => { if (current) setTerms(now) }, () => {})
    return () => { current = false }
  }, [making, project.id])
  const start = () => {
    setRecover(false)
    setStopping(false)
    void make(coverAtMs)
  }
  const toCover = () => { closeFinish(); openPanel('cover') }
  const plain = cx('inline-flex h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold text-accent-deep hover:bg-accent-soft', FOCUS)
  const picture = cover ? <MadeCover url={cover.url} /> : <CoverFrame />
  const download = file && <DownloadLink file={file} title={project.title} old={changed} />

  if (making) {
    const step = t(`steps.${job?.step || 'waiting'}`)
    const running = job?.status === 'running'
    return (
      <Columns picture={picture}>
        {/* The step is read out when it changes, the percentage is not. */}
        <div className="flex justify-between gap-3 text-sm font-semibold"><p role="status">{step}</p>{running && <span className="tabular-nums">{job.progress}%</span>}</div>
        {running ? <ProgressBar label={h('making')} percent={job.progress} /> : <div aria-hidden="true" className="h-2 animate-pulse rounded-full bg-accent/25 motion-reduce:animate-none" />}
        <p className="text-sm text-ink-muted">{h(goal === 'schedule' ? 'goesOnMaking' : 'mayClose')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cx(PRIMARY, TALL)} onClick={leave}>{h('keepEditing')}</button>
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
  const short = total < MIN_MS
  const spent = error === 'daily_limit' || Boolean(terms?.full)
  const lacking = terms !== null && terms.cost > terms.left
  const tooLong = Boolean(terms?.trial && terms.charge !== 'reel' && total > terms.trial.maxSeconds * 1000)
  const seePlans = <button type="button" className={cx(SECONDARY, 'h-9')} onClick={() => void showUpgradeDialog(router.push)}>{t('media.seePlans')}</button>
  return (
    <Columns picture={picture}>
      {!short && !spent && (
        <div>
          {cover ? <p className="text-sm text-ink-muted">{h('coverMade')}</p> : (
            <>
              <Slider label={h('cover')} min={0} max={Math.floor(last)} step={100} value={Math.round(coverAtMs)} show={clock(coverAtMs, true)} onChange={(ms) => { setCoverAtMs(ms); seek(ms) }} />
              <p className="mt-1 text-xs text-ink-muted">{h('coverHint')}</p>
            </>
          )}
          <button type="button" className={cx(plain, '-ml-2 px-2')} onClick={toCover}><GalleryVerticalEnd size={16} aria-hidden="true" />{h(cover ? 'editCover' : 'makeCover')}</button>
        </div>
      )}
      {short ? <Note tone="warn" icon={CircleAlert} title={h('tooShort')} />
        : spent ? <Note tone="warn" icon={CircleAlert} title={h('limitTitle')} text={h('limitText', { count: terms?.perDay ?? 0 })} />
        : lacking ? <Note tone="warn" icon={Coins} title={terms.trial ? t('media.trialUsed') : t('media.short', { short: terms.cost - terms.left })} text={terms.trial ? terms.trial.deleteAt ? h('trialRepeatsUsed', { count: terms.trial.repeats }) : h('trialUsed', { count: terms.trial.videos }) : h('shortHint', { cost: terms.cost, left: terms.left })}>
          {terms.trial ? seePlans : <Link href={UPGRADE_HREF} className={cx(SECONDARY, 'h-9')}>{t('media.addCredits')}</Link>}
        </Note>
        : tooLong && terms?.trial ? <Note tone="warn" icon={CircleAlert} title={h('trialLength', { seconds: terms.trial.maxSeconds })} text={h('trialLengthHint')}>{seePlans}</Note>
          : error && error !== 'cancelled' ? <Note tone="bad" icon={CircleAlert} title={h('failedTitle')} text={`${t(`errors.${error}`)} ${h('safe')}`} />
            : error === 'cancelled' ? <Note title={h('cancelled')} text={h('safe')} />
              : changed && <Note tone="warn" icon={CircleAlert} title={h('staleTitle')} text={t('finish.old')} />}
      {goal === 'schedule' && <p className="text-sm text-ink-muted">{h('goesOn')}</p>}
      <div className="grid gap-2">
        <button type="button" disabled={short || spent || lacking || tooLong} onClick={start} className={cx(PRIMARY, TALL)}>{goal === 'schedule' ? h('makeThenSchedule') : t(file || error ? 'finish.again' : 'finish.make')}</button>
        {download}
        {recover && <button type="button" onClick={() => setRecover(false)} className={cx(SECONDARY, TALL)}>{h('keepFile')}</button>}
      </div>
      {terms && !lacking && !spent && <ExportPrice terms={terms} />}
    </Columns>
  )
}

function ExportPrice({ terms: { charge, cost, left, until, trial } }: { terms: ExportTerms }) {
  const { locale } = useEditor()
  const t = useTranslations('video.halaman.finish')
  const text = charge === 'reel' ? t('priceReel')
    : charge === 'repeat' ? t(trial ? 'priceRepeatTrial' : 'priceRepeat', { until: until ? formatShortDateTime(new Date(until), locale) : '', count: trial?.repeats ?? 0 })
      : trial ? t('priceTrial', { count: trial.videos, seconds: trial.maxSeconds, repeats: trial.repeats, days: trial.days }) : t('pricePaid', { cost, left })
  return <p className="flex gap-2 text-xs text-ink-muted"><Coins size={14} className="mt-px shrink-0" aria-hidden="true" /><span>{text}</span></p>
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

function MadeCover({ url }: { url: string }) {
  const t = useTranslations('video.halaman.finish')
  // eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour
  return <img src={url} alt={t('cover')} className="aspect-[9/16] w-full rounded-lg bg-black object-cover" />
}

/** A live copy of the preview behind the dialog, so the cover is seen while it is chosen. */
function CoverFrame() {
  const { doc } = useEditor()
  const t = useTranslations('video.halaman.finish')
  const ref = useRef<HTMLCanvasElement>(null)
  const { width, height } = VIDEO_SIZES[doc.ratio]
  useEffect(() => {
    const copy = ref.current
    const ctx = copy?.getContext('2d')
    if (!copy || !ctx) return
    let next = 0
    const draw = () => {
      const preview = document.querySelector<HTMLCanvasElement>('canvas[role="img"]')
      if (preview?.width) ctx.drawImage(preview, 0, 0, copy.width, copy.height)
      next = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(next)
  }, [width, height])
  return <canvas ref={ref} width={400} height={Math.round((400 * height) / width)} aria-label={t('cover')} role="figure" className="block w-full rounded-lg bg-black" />
}
