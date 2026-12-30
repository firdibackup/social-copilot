'use client'

import { CalendarClock, CircleAlert, CircleCheck, Coins, Download, GalleryVerticalEnd, ImageIcon, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { showUpgradeDialog, UPGRADE_HREF } from '@/components/upgrade-dialog'
import { CAPTION_MAX_LENGTH, inspectCaption } from '@/lib/caption'
import { firstOpenDay, formatShortDateTime, formatTime, parseWibInput, slotLabel, suggestedSlot, timesOn, toWibInput } from '@/lib/format'
import { errorCode, videoApi } from '@/lib/video/client'
import { creditLines } from '@/lib/video/compose'
import { VIDEO_SIZES } from '@/lib/video/doc'
import { isCurrent } from '@/lib/video/doc-key'
import type { ExportTerms, ProjectPost, VideoErrorCode, VideoRender } from '@/lib/video/options'
import { ALERT, clock, cx, FIELD, FOCUS, IconButton, Note, PRIMARY, ProgressBar, SECONDARY, Segmented, Slider, Switch } from './controls'
import { useEditor } from './editor-context'
import { useInstagram, useMayPublish } from './instagram'
import { CoverDownload } from './panel-cover'

const TALL = 'h-11'
/** Reels takes nothing shorter; the server checks the same. */
const MIN_MS = 3000
const FRAME_MS = 1000 / 30
type View = 'finish' | 'schedule' | 'drafted' | 'scheduled'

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
  const { openFinish } = useEditor()
  return (
    <div role="status" className="fixed bottom-20 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1 rounded-xl bg-[#171827] py-1.5 pr-1.5 pl-4 text-sm font-medium text-white shadow-lg">
      <span className="mr-2">{t(`halaman.finish.${news === 'done' ? 'doneTitle' : 'failedTitle'}`)}</span>
      <button type="button" onClick={openFinish} className={cx('h-11 rounded-lg px-3 font-semibold underline underline-offset-4 hover:bg-[#fff]/10', FOCUS)}>{t('halaman.finish.see')}</button>
      <IconButton icon={X} label={t('finish.close')} onClick={gone} className="size-11 text-white hover:bg-[#fff]/10" />
    </div>
  )
}

/** Makes the file, then hands it to the owner: download, a draft, or a planned reel. Nothing is published from here at once. */
function FinishDialog({ caption, setCaption }: { caption: string; setCaption: (caption: string) => void }) {
  const { render: { file, job }, closeFinish: close } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman')
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [view, setView] = useState<View>('finish')
  const [at, setAt] = useState('')
  useEffect(() => { dialog.current?.showModal() }, [])
  const title = view === 'schedule' ? h('schedule.title') : view === 'drafted' ? h('schedule.drafted') : view === 'scheduled' ? h('schedule.scheduled') : job ? h('finish.making') : t('finish.title')
  // The button that led to the next step is gone, and the keyboard with it.
  useEffect(() => { if (!dialog.current?.contains(document.activeElement)) heading.current?.focus() }, [title])
  return (
    <dialog ref={dialog} aria-labelledby={id} onClose={close} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      className={cx('m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl border border-hairline bg-white p-0 text-ink shadow-xl backdrop:bg-[rgb(20_21_31/0.36)] backdrop:backdrop-blur-[3px]', view === 'schedule' ? 'max-w-[704px]' : 'max-w-[624px]')}>
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-hairline bg-white py-2 pr-2 pl-5">
        <h2 ref={heading} id={id} tabIndex={-1} className="text-base font-semibold outline-none">{title}</h2>
        <IconButton icon={X} label={t('finish.close')} onClick={() => dialog.current?.close()} className="size-11" />
      </div>
      {view === 'finish' ? <Finish toSchedule={() => setView('schedule')} leave={() => dialog.current?.close()} />
        : view === 'schedule' && file ? <Schedule file={file} caption={caption} setCaption={setCaption} back={() => setView('finish')} done={(when) => { setAt(when ?? ''); setView(when ? 'scheduled' : 'drafted') }} />
          : <Posted at={at} leave={() => dialog.current?.close()} />}
    </dialog>
  )
}

const Columns = ({ picture, children }: { picture: ReactNode; children: ReactNode }) => (
  <div className="grid gap-5 p-5 sm:grid-cols-[200px_minmax(0,1fr)]">
    <div className="mx-auto w-full max-w-[200px] max-sm:max-w-[150px]">{picture}</div>
    <div className="min-w-0 space-y-4">{children}</div>
  </div>
)

function Finish({ toSchedule, leave }: { toSchedule: () => void; leave: () => void }) {
  const { locale, project, doc, revision, save, total, finishAt, seek, cover, closeFinish, openPanel, render: { file, job, starting, error, make, cancel } } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.finish')
  const mayPublish = useMayPublish()
  const last = Math.max(0, total - FRAME_MS)
  const [coverAtMs, setCoverAtMs] = useState(Math.min(finishAt ?? 0, last))
  const [recover, setRecover] = useState(false)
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
  // Undoing the last change brings the finished file back: what counts is what is in the video, not how often it was saved.
  const changed = useMemo(() => file !== null && !isCurrent(file, { revision: save.state === 'saved' ? revision : -1, doc }), [file, revision, save.state, doc])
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
        <p className="text-sm text-ink-muted">{h('mayClose')}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={cx(PRIMARY, TALL)} onClick={leave}>{h('keepEditing')}</button>
          <button type="button" disabled={!job || stopping} className={cx(SECONDARY, TALL)} onClick={() => { setStopping(true); void cancel().finally(() => setStopping(false)) }}>{stopping ? h('cancelling') : t('finish.cancel')}</button>
        </div>
      </Columns>
    )
  }
  if (file && !changed && !recover && (!error || error === 'cancelled')) {
    return (
      <Columns picture={<video key={file.url} src={file.url} poster={cover?.url ?? file.coverUrl} controls playsInline preload="none" aria-label={h('doneTitle')} className="w-full rounded-lg bg-black" style={{ aspectRatio: `${file.width} / ${file.height}` }} />}>
        <div>
          <p className="flex items-center gap-2 font-semibold"><CircleCheck size={18} className="shrink-0 text-mint-ink" aria-hidden="true" />{h('doneTitle')}</p>
          <p className="mt-1 text-sm text-ink-muted">{h(mayPublish ? 'doneText' : 'doneDownload')}</p>
          <Size file={file} />
          {terms?.trial?.deleteAt && <p className="mt-1 text-xs text-ink-muted">{h('deleteAt', { date: formatShortDateTime(new Date(terms.trial.deleteAt), locale) })}</p>}
        </div>
        <div className="grid gap-2">
          {mayPublish && <button type="button" className={cx(PRIMARY, TALL)} onClick={toSchedule}><CalendarClock size={16} aria-hidden="true" />{t('halaman.schedule.title')}</button>}
          <DownloadLink file={file} title={project.title} main={!mayPublish} />
          {cover && <CoverDownload cover={cover} title={project.title} className={cx(SECONDARY, TALL)} />}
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
      <div className="grid gap-2">
        <button type="button" disabled={short || spent || lacking || tooLong} onClick={start} className={cx(PRIMARY, TALL)}>{t(file || error ? 'finish.again' : 'finish.make')}</button>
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

function Schedule({ file, caption, setCaption, back, done }: { file: VideoRender; caption: string; setCaption: (caption: string) => void; back: () => void; done: (at: string | null) => void }) {
  const { project, doc, locale, cover } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.schedule')
  const router = useRouter()
  const instagram = useInstagram()
  const id = useId()
  /** Undefined until it is known. */
  const [planned, setPlanned] = useState<Date | null | undefined>(undefined)
  const saved = useRef(caption)
  const [now] = useState(() => new Date())
  const [mode, setMode] = useState<'auto' | 'draft'>(instagram === null ? 'draft' : 'auto')
  const [day, setDay] = useState(() => suggestedSlot(now, locale).value.slice(0, 10))
  const [time, setTime] = useState(() => suggestedSlot(now, locale).value.slice(11))
  const [credited, setCredited] = useState(true)
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  // A video that is on the schedule already is moved, not added: say so, and start from the time it has.
  useEffect(() => {
    const leave = new AbortController()
    videoApi<{ post: ProjectPost | null }>(`projects/${project.id}/post`, { signal: leave.signal }).then(({ post }) => {
      if (leave.signal.aborted) return
      const when = post?.status === 'scheduled' && post.scheduledAt ? new Date(post.scheduledAt) : null
      setPlanned(when)
      if (!when) return
      const [date, clockTime] = toWibInput(when).split('T')
      if (!timesOn(date, new Date()).includes(clockTime)) return
      setDay(date)
      setTime(clockTime)
    }).catch((cause: unknown) => {
      if (leave.signal.aborted) return
      setPlanned(null)
      setError(errorCode(cause))
    })
    return () => leave.abort()
  }, [project.id])

  const missing = creditLines(doc).filter((line) => !caption.includes(line))
  const whole = credited && missing.length ? [caption.trimEnd(), missing.join('\n')].filter(Boolean).join('\n\n') : caption
  const { length, errors } = inspectCaption(whole, locale)
  const times = timesOn(day, now)
  const hour = times.includes(time) ? time : times[0]
  const at = hour ? `${day}T${hour}` : null

  const post = async () => {
    setPosting(true)
    setError(null)
    try {
      await videoApi(`projects/${project.id}/post`, { method: 'POST', body: { caption: whole, ...(mode === 'auto' && { at }) } })
      done(mode === 'auto' ? at : null)
    } catch (cause) {
      const code = errorCode(cause)
      setError(code)
      if (code === 'trial') void showUpgradeDialog(router.push)
    } finally {
      setPosting(false)
    }
  }
  const keep = () => {
    if (caption === saved.current) return
    const before = saved.current
    saved.current = caption
    videoApi(`projects/${project.id}`, { method: 'PATCH', body: { caption } }).catch((cause: unknown) => { saved.current = before; setError(errorCode(cause)) })
  }
  return (
    <Columns picture={(
      <>
        {cover ? <MadeCover url={cover.url} /> : (
          // eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour
          <img src={file.coverUrl} alt={t('halaman.finish.cover')} className="w-full rounded-lg bg-black" style={{ aspectRatio: `${file.width} / ${file.height}` }} />
        )}
        {instagram && <p className="mt-2 truncate text-center text-sm font-semibold">@{instagram.username}</p>}
      </>
    )}>
      <div>
        <div className="mb-1 flex items-baseline justify-between gap-3">
          <label htmlFor={`${id}-caption`} className="text-sm font-semibold">{t('finish.caption')}</label>
          <span id={`${id}-count`} className={cx('text-xs tabular-nums', errors.length ? 'font-semibold text-red-700' : 'text-ink-muted')}>{h('count', { count: length.toLocaleString(locale), max: CAPTION_MAX_LENGTH.toLocaleString(locale) })}</span>
        </div>
        <textarea id={`${id}-caption`} rows={6} value={caption} aria-invalid={errors.length > 0 || undefined} aria-describedby={`${id}-count`} onChange={(event) => setCaption(event.target.value)} onBlur={keep} className={cx(FIELD, 'py-2 max-lg:text-base')} />
        {errors.map((line) => <p key={line} role="alert" className="mt-1 text-xs text-red-700">{line}</p>)}
      </div>
      {missing.length > 0 && (
        <div className="space-y-1">
          <Switch label={t('finish.credits')} on={credited} onChange={setCredited} />
          <p className="line-clamp-4 text-xs break-words whitespace-pre-line text-ink-muted">{missing.join('\n')}</p>
        </div>
      )}
      <div className="space-y-3">
        <p id={`${id}-when`} className="text-sm font-semibold">{h('when')}</p>
        <div className="[&_button]:min-h-10 [&_button]:text-sm"><Segmented label={h('when')} value={mode} options={[['auto', h('auto')], ['draft', h('draft')]]} onChange={setMode} /></div>
        {instagram === null && <Note title={h('noInstagram')} text={h('noInstagramText')}><Link href="/pengaturan#instagram" className={cx(SECONDARY, TALL)}>{h('connect')}</Link></Note>}
        {mode === 'auto' ? (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor={`${id}-day`} className="mb-1 block text-xs text-ink-muted">{h('day')}</label>
                <input id={`${id}-day`} type="date" value={day} min={firstOpenDay(now)} onChange={(event) => setDay(event.target.value)} className={cx(FIELD, 'h-11 max-lg:text-base')} />
              </div>
              <div>
                <label htmlFor={`${id}-time`} className="mb-1 block text-xs text-ink-muted">{h('time')}</label>
                <select id={`${id}-time`} value={hour ?? ''} disabled={!hour} onChange={(event) => setTime(event.target.value)} className={cx(FIELD, 'h-11 max-lg:text-base')}>
                  {times.map((value) => <option key={value} value={value}>{formatTime(parseWibInput(`${day}T${value}`)!, locale)}</option>)}
                </select>
              </div>
            </div>
            <p className="text-xs text-ink-muted">{h(hour ? 'soonest' : 'pastDay')}</p>
          </>
        ) : <p className="text-xs text-ink-muted">{h('draftHint')}</p>}
      </div>
      {planned && <Note tone="warn" icon={CalendarClock} title={h('planned', { when: slotLabel(planned, now, locale) })} text={h(mode === 'auto' ? 'plannedMove' : 'plannedLoosen')} />}
      <p className="text-xs text-ink-muted">{t('finish.rights')}</p>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={posting || planned === undefined || errors.length > 0 || (mode === 'auto' && !at)} className={cx(PRIMARY, TALL, 'flex-1')} onClick={() => void post()}>{posting ? h('saving') : h(mode === 'auto' ? planned ? 'confirmMove' : 'confirm' : planned ? 'saveLoosen' : 'saveDraft')}</button>
        <button type="button" disabled={posting} className={cx(SECONDARY, TALL)} onClick={back}>{h('back')}</button>
      </div>
    </Columns>
  )
}

function Posted({ at, leave }: { at: string; leave: () => void }) {
  const { locale } = useEditor()
  const h = useTranslations('video.halaman')
  const t = useTranslations('video.finish')
  const instagram = useInstagram()
  const when = parseWibInput(at)
  return (
    <div className="space-y-4 p-5">
      <p role="status" className="flex items-start gap-2 text-sm"><CircleCheck size={18} className="shrink-0 text-mint-ink" aria-hidden="true" />{when ? h('schedule.scheduledText', { when: slotLabel(when, new Date(), locale), account: instagram ? `@${instagram.username}` : 'Instagram' }) : h('schedule.draftedText')}</p>
      <div className="flex flex-wrap gap-2">
        {/* A draft has no day, so only the list shows it. */}
        <Link href={when ? `/kalender?bulan=${at.slice(0, 7)}` : '/kalender?tampilan=daftar'} className={cx(PRIMARY, TALL)}>{t('calendar')}</Link>
        <button type="button" className={cx(SECONDARY, TALL)} onClick={leave}>{h('finish.keepEditing')}</button>
      </div>
    </div>
  )
}
