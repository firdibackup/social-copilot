'use client'

import { CalendarClock, CircleAlert, GalleryVerticalEnd, LoaderCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { PlatformRow, TikTokRow } from '@/app/(app)/buat/platform-dialog'
import { TikTokDialog } from '@/app/(app)/buat/tiktok-dialog'
import { InstagramIcon, ThreadsIcon } from '@/components/platform-icons'
import { showUpgradeDialog } from '@/components/upgrade-dialog'
import { inspectCaption } from '@/lib/caption'
import { firstOpenDay, formatTime, parseWibInput, slotLabel, suggestedSlot, timesOn, toWibInput } from '@/lib/format'
import { THREADS_TEXT_LIMIT } from '@/lib/thread-items'
import { errorCode, videoApi } from '@/lib/video/client'
import { creditLines } from '@/lib/video/compose'
import type { PostPlan, VideoErrorCode, VideoRender } from '@/lib/video/options'
import { CaptionField } from './caption-field'
import { ALERT, cx, FIELD, FOCUS, Note, PRIMARY, SECONDARY, Segmented, Switch } from './controls'
import { useEditor } from './editor-context'
import { BlockNote, CoverFrame, CoverSlider, ExportPrice, MadeCover, useCoverAt, useExportBlock, useExportTerms } from './finish-parts'
import { useInstagram } from './instagram'

const TALL = 'h-11'
const LINK = 'font-medium text-ink underline underline-offset-2'
type When = 'slot' | 'own' | 'now'

interface ScheduleProps {
  /** The file of exactly what is in the editor; null when the video is still to be made, which then goes on by itself. */
  file: VideoRender | null
  caption: string
  setCaption: (caption: string) => void
}

/** Where the video goes and when, the same choices as for a carousel. Read again at every opening, so an account that was just connected is there. */
export function SchedulePost(props: ScheduleProps) {
  const { project } = useEditor()
  const t = useTranslations('video')
  const [plan, setPlan] = useState<PostPlan | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const leave = new AbortController()
    videoApi<PostPlan>(`projects/${project.id}/post`, { signal: leave.signal })
      .then((answer) => { if (!leave.signal.aborted) setPlan(answer) }, (cause: unknown) => { if (!leave.signal.aborted) setError(errorCode(cause)) })
    return () => leave.abort()
  }, [project.id, attempt])
  if (plan) return <ScheduleForm {...props} plan={plan} />
  if (error) {
    return (
      <div className="p-5">
        <Note tone="bad" icon={CircleAlert} title={t(`errors.${error}`)}>
          <button type="button" className={cx(SECONDARY, TALL)} onClick={() => { setError(null); setAttempt((count) => count + 1) }}>{t('halaman.schedule.retry')}</button>
        </Note>
      </div>
    )
  }
  return <p role="status" className="flex min-h-64 items-center justify-center gap-2 p-5 text-sm text-ink-muted"><LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('halaman.schedule.loading')}</p>
}

function ScheduleForm({ file, caption, setCaption, plan: { post, targets, platforms: { reels, threads, tiktok }, slots, captionCost } }: ScheduleProps & { plan: PostPlan }) {
  const { project, doc, locale, cover, total, closeFinish, openPanel, render: { job, schedule }, files } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.schedule')
  const p = useTranslations('editor.platformDialog')
  const router = useRouter()
  const instagram = useInstagram()
  const id = useId()
  const [now] = useState(() => new Date())
  const planned = post?.status === 'scheduled' && post.scheduledAt ? new Date(post.scheduledAt) : null
  const isOut = post?.status === 'published'

  const [onInstagram, setOnInstagram] = useState(reels && instagram !== null && (targets?.instagram ?? true))
  const [story, setStory] = useState(targets?.story ?? false)
  const [onThreads, setOnThreads] = useState(threads.link === 'active' && (targets?.threads ?? false))
  // TikTok asks its creators to choose for every post, so what an older post had is not taken along.
  const [toTikTok, setToTikTok] = useState(tiktok?.link === 'active' && !isOut ? targets?.tiktok ?? null : null)
  const tiktokDialog = useRef<HTMLDialogElement>(null)
  const [tiktokOpened, setTiktokOpened] = useState(0)

  const [when, setWhen] = useState<When>(planned || !slots.length ? 'own' : 'slot')
  const [slot, setSlot] = useState(slots[0] ?? '')
  // A video that is on the schedule already is moved, not added: start from the time it has.
  const [start] = useState(() => {
    const [day, time] = planned ? toWibInput(planned).split('T') : []
    return day && time && timesOn(day, now).includes(time) ? `${day}T${time}` : suggestedSlot(now, locale).value
  })
  const [day, setDay] = useState(start.slice(0, 10))
  const [time, setTime] = useState(start.slice(11))
  const [credited, setCredited] = useState(true)
  const [posting, setPosting] = useState<'post' | 'draft' | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [aiCost, setAiCost] = useState(captionCost)
  const [writing, setWriting] = useState(false)
  const coverAt = useCoverAt()
  const [still, setStill] = useState('')
  // With a file, or one being made already, nothing has to be paid here.
  const toMake = !file && !job
  const terms = useExportTerms(toMake)
  const found = useExportBlock(terms)
  const block = toMake ? found : null

  const missing = creditLines(doc, files).filter((line) => !caption.includes(line))
  const whole = credited && missing.length ? [caption.trimEnd(), missing.join('\n')].filter(Boolean).join('\n\n') : caption
  const { length, errors } = inspectCaption(whole, locale)
  const times = timesOn(day, now)
  const hour = times.includes(time) ? time : times[0]
  const at = when === 'slot' ? slot : when === 'own' && hour ? `${day}T${hour}` : ''
  const somewhere = onInstagram || onThreads

  const closed = posting !== null || writing || block !== null || errors.length > 0

  const send = async (kind: 'post' | 'draft') => {
    setPosting(kind)
    setError(null)
    const asDraft = kind === 'draft'
    try {
      const atOnce = !asDraft && when === 'now'
      await schedule({
        // A draft may wait without a place: it stays an Instagram draft, as in Buat.
        caption: whole, instagram: onInstagram || !somewhere, story: onInstagram && story, threads: onThreads, tiktok: somewhere ? toTikTok : null, coverAtMs: Math.round(coverAt.coverAtMs),
        ...(!asDraft && (atOnce ? { now: true } : { at })),
      }, { now: atOnce, at: asDraft || atOnce ? null : parseWibInput(at)?.toISOString() ?? null })
      // On to the calendar, where it is seen being made; only the list shows what has no day. The form stays as it is until that page is there.
      router.push(asDraft || atOnce ? '/kalender?tampilan=daftar' : `/kalender?bulan=${at.slice(0, 7)}`)
    } catch (cause) {
      const code = errorCode(cause)
      setError(code)
      if (code === 'trial' || code === 'plan_needed') void showUpgradeDialog(router.push)
      setPosting(null)
    }
  }
  const connect = (text: 'message2' | 'message4', link: 'message3' | 'message5', href: string) => <>{p(text)}{' '}<a href={href} className={LINK}>{p(link)}</a></>

  return (
    <>
      <div className="grid gap-5 p-5 sm:grid-cols-[200px_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-[200px] max-sm:max-w-[120px]">
          {cover ? <MadeCover url={cover.url} /> : file ? (
            // eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour
            <img src={file.coverUrl} alt={t('halaman.finish.cover')} className="w-full rounded-lg bg-black" style={{ aspectRatio: `${file.width} / ${file.height}` }} />
          ) : <CoverFrame />}
          {!cover && toMake && <div className="mt-2"><CoverSlider at={coverAt} /></div>}
          {!job && <button type="button" onClick={() => { closeFinish(); openPanel('cover') }} className={cx('relative left-1/2 mt-1 inline-flex min-h-11 w-max -translate-x-1/2 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-accent-deep hover:bg-accent-soft', FOCUS)}><GalleryVerticalEnd size={16} aria-hidden="true" />{t(`halaman.finish.${cover ? 'editCover' : 'makeCover'}`)}</button>}
        </div>
        <div className="min-w-0 space-y-5">
          {block && <BlockNote block={block} terms={terms} />}
          {planned && <Note tone="warn" icon={CalendarClock} title={h('planned', { when: slotLabel(planned, now, locale) })} text={h('plannedMove')} />}
          {isOut && <Note tone="warn" icon={CircleAlert} title={h('isOut')} text={h('isOutText')} />}
          <section aria-labelledby={`${id}-where`}>
            <h3 id={`${id}-where`} className="mb-2 text-sm font-semibold">{h('where')}</h3>
            <ul className="divide-y divide-hairline rounded-xl border border-hairline">
              <PlatformRow icon={<InstagramIcon />} name="Instagram" username={instagram?.username ?? null} checked={onInstagram} onChange={setOnInstagram}
                disabled={!onInstagram && (!reels || instagram === null)}
                note={!reels ? h('reelsClosed') : instagram === null ? connect('message2', 'message3', '/pengaturan#instagram') : null}>
                {onInstagram && (
                  <label className="flex items-start gap-2.5 pl-12 text-sm">
                    <input type="checkbox" checked={story} onChange={(event) => setStory(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent" />
                    <span><span className="block font-medium text-ink">{p('message11')}</span><span className="block text-xs text-ink-muted">{h('storyHint')}</span></span>
                  </label>
                )}
              </PlatformRow>
              <PlatformRow icon={<ThreadsIcon />} name="Threads" username={threads.link === 'none' ? null : threads.username} checked={onThreads} onChange={setOnThreads} disabled={threads.link !== 'active'}
                note={threads.link === 'none' ? connect('message2', 'message3', '/api/auth/threads/start') : threads.link === 'needs_reconnect' ? connect('message4', 'message5', '/api/auth/threads/start') : null}>
                {onThreads && whole.length > THREADS_TEXT_LIMIT && <p className="pl-12 text-xs text-ink-muted">{h('threadsLong', { max: THREADS_TEXT_LIMIT })}</p>}
              </PlatformRow>
              {tiktok && <TikTokRow {...tiktok} enabled={toTikTok !== null} onOpen={() => { setStill(previewStill()); setTiktokOpened((count) => count + 1); tiktokDialog.current?.showModal() }} />}
            </ul>
            {!somewhere && <p className="mt-2 text-xs text-ink-muted">{h(toTikTok ? 'pickWithTikTok' : 'pick')}</p>}
          </section>
          <section aria-labelledby={`${id}-when`} className="space-y-3">
            <h3 id={`${id}-when`} className="text-sm font-semibold">{h('when')}</h3>
            <div className="[&_button]:min-h-10 [&_button]:text-sm"><Segmented label={h('when')} value={when} options={[['slot', h('slot')], ['own', h('own')], ['now', h('now')]]} onChange={setWhen} /></div>
            {when === 'slot' ? slots.length ? (
              <>
                <div role="group" aria-label={h('slot')} className="flex flex-wrap gap-2">
                  {slots.map((value) => (
                    <button key={value} type="button" aria-pressed={slot === value} onClick={() => setSlot(value)}
                      className={cx('min-h-11 rounded-lg border px-3 text-sm font-medium tabular-nums', FOCUS, slot === value ? 'border-accent bg-accent-soft text-accent-deep' : 'border-hairline text-ink hover:bg-zinc-50')}>{slotLabel(parseWibInput(value)!, now, locale)}</button>
                  ))}
                </div>
                <p className="text-xs text-ink-muted">{h('slotHint')}</p>
              </>
            ) : <p className="text-xs text-ink-muted">{h('noSlots')}</p> : when === 'own' ? (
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
            ) : <p className="text-xs text-ink-muted">{h(file ? 'nowHint' : 'nowHintMade')}</p>}
          </section>
          <CaptionField caption={caption} setCaption={setCaption} cost={aiCost} setCost={setAiCost} length={length} errors={errors} busy={writing} setBusy={setWriting} auto={!block && (!toMake || terms !== null)} />
          {missing.length > 0 && (
            <div className="space-y-1">
              <Switch label={t('finish.credits')} on={credited} onChange={setCredited} />
              <p className="line-clamp-4 text-xs break-words whitespace-pre-line text-ink-muted">{missing.join('\n')}</p>
            </div>
          )}
        </div>
      </div>
      <div className="sticky bottom-0 space-y-2 border-t border-hairline bg-white px-5 py-3">
        {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
        {!file && !block && <p className="text-sm text-ink-muted sm:text-right">{h('madeAfter')}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={closed} className={cx(SECONDARY, TALL, 'max-sm:flex-1')} onClick={() => void send('draft')}>{posting === 'draft' ? h('saving') : h(planned ? 'saveLoosen' : 'saveDraft')}</button>
          <button type="button" disabled={closed || !somewhere || (when !== 'now' && !at)} className={cx(PRIMARY, TALL, 'max-sm:flex-1')} onClick={() => void send('post')}>{posting === 'post' ? h('saving') : h(when === 'now' ? 'confirmNow' : planned ? 'confirmMove' : 'confirm')}</button>
        </div>
        {toMake && terms && !block && <div className="flex sm:justify-end"><ExportPrice terms={terms} /></div>}
        <p className="text-xs text-ink-muted sm:text-right">{t('finish.rights')}</p>
      </div>
      {tiktok && (
        <TikTokDialog dialogRef={tiktokDialog} content={{ projectId: project.id }} opened={tiktokOpened} link={tiktok.link} isOut={false}
          current={toTikTok && { enabled: true, status: 'pending', lastError: null, permalink: null, options: toTikTok }}
          photos={[{ id: 'cover', url: cover?.url ?? file?.coverUrl ?? still }]} video={{ url: file?.url ?? null, seconds: (file?.durationMs ?? total) / 1000 }} caption={whole}
          onSave={async (options) => { setToTikTok(options); return null }} onRemove={async () => { setToTikTok(null); return null }} />
      )}
    </>
  )
}

/** The picture in the preview now, for a video that has no file to take one from. */
function previewStill(): string {
  try {
    return document.querySelector<HTMLCanvasElement>('canvas[role="img"]')?.toDataURL('image/jpeg', 0.7) ?? ''
  } catch {
    // A canvas that holds a picture of another site doesn't give itself away.
    return ''
  }
}
