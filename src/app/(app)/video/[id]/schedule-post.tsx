'use client'

import { CalendarClock, CircleAlert, CircleCheck, LoaderCircle } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { PlatformRow, TikTokRow } from '@/app/(app)/buat/platform-dialog'
import { TikTokDialog } from '@/app/(app)/buat/tiktok-dialog'
import { InstagramIcon, ThreadsIcon } from '@/components/platform-icons'
import { showUpgradeDialog } from '@/components/upgrade-dialog'
import { CAPTION_MAX_LENGTH, inspectCaption } from '@/lib/caption'
import { firstOpenDay, formatTime, parseWibInput, slotLabel, suggestedSlot, timesOn, toWibInput } from '@/lib/format'
import { THREADS_TEXT_LIMIT } from '@/lib/thread-items'
import { errorCode, videoApi } from '@/lib/video/client'
import { creditLines } from '@/lib/video/compose'
import type { PostPlan, VideoErrorCode, VideoRender } from '@/lib/video/options'
import { ALERT, cx, FIELD, FOCUS, Note, PRIMARY, SECONDARY, Segmented, Switch } from './controls'
import { useEditor } from './editor-context'
import { useInstagram } from './instagram'

const TALL = 'h-11'
const LINK = 'font-medium text-ink underline underline-offset-2'
type When = 'slot' | 'own' | 'now'

/** What became of the video: a day on the calendar, on its way, or a draft. */
export interface Outcome { kind: 'scheduled' | 'sent' | 'drafted'; at: string; places: string[] }

interface ScheduleProps {
  file: VideoRender
  picture: ReactNode
  caption: string
  setCaption: (caption: string) => void
  toFile: () => void
  done: (outcome: Outcome) => void
}

/** Where the finished video goes and when, the same choices as for a carousel. Read again at every opening, so an account that was just connected is there. */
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

function ScheduleForm({ file, picture, caption, setCaption, toFile, done, plan: { post, targets, platforms: { reels, threads, tiktok }, slots } }: ScheduleProps & { plan: PostPlan }) {
  const { project, doc, locale, cover } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.schedule')
  const p = useTranslations('editor.platformDialog')
  const router = useRouter()
  const instagram = useInstagram()
  const id = useId()
  const saved = useRef(caption)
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

  const missing = creditLines(doc).filter((line) => !caption.includes(line))
  const whole = credited && missing.length ? [caption.trimEnd(), missing.join('\n')].filter(Boolean).join('\n\n') : caption
  const { length, errors } = inspectCaption(whole, locale)
  const times = timesOn(day, now)
  const hour = times.includes(time) ? time : times[0]
  const at = when === 'slot' ? slot : when === 'own' && hour ? `${day}T${hour}` : ''
  const somewhere = onInstagram || onThreads

  const send = async (kind: 'post' | 'draft') => {
    setPosting(kind)
    setError(null)
    const asDraft = kind === 'draft'
    try {
      await videoApi(`projects/${project.id}/post`, {
        method: 'POST',
        // A draft may wait without a place: it stays an Instagram draft, as in Buat.
        body: { caption: whole, instagram: onInstagram || !somewhere, story: onInstagram && story, threads: onThreads, tiktok: somewhere ? toTikTok : null, ...(!asDraft && (when === 'now' ? { now: true } : { at })) },
      })
      const places = [onInstagram && (instagram ? `Instagram @${instagram.username}` : 'Instagram'), onThreads && 'Threads', toTikTok && 'TikTok'].filter((place) => typeof place === 'string')
      done({ kind: asDraft ? 'drafted' : when === 'now' ? 'sent' : 'scheduled', at, places })
    } catch (cause) {
      const code = errorCode(cause)
      setError(code)
      if (code === 'trial' || code === 'plan_needed') void showUpgradeDialog(router.push)
    } finally {
      setPosting(null)
    }
  }
  const keep = () => {
    if (caption === saved.current) return
    const before = saved.current
    saved.current = caption
    videoApi(`projects/${project.id}`, { method: 'PATCH', body: { caption } }).catch((cause: unknown) => { saved.current = before; setError(errorCode(cause)) })
  }
  const connect = (text: 'message2' | 'message4', link: 'message3' | 'message5', href: string) => <>{p(text)}{' '}<a href={href} className={LINK}>{p(link)}</a></>

  return (
    <>
      <div className="grid gap-5 p-5 sm:grid-cols-[200px_minmax(0,1fr)]">
        <div className="mx-auto w-full max-w-[200px] max-sm:max-w-[120px]">
          {picture}
          <button type="button" onClick={toFile} className={cx('mt-1 inline-flex min-h-11 w-full items-center justify-center rounded-lg px-2 text-center text-sm font-semibold text-accent-deep hover:bg-accent-soft', FOCUS)}>{h('toFile')}</button>
        </div>
        <div className="min-w-0 space-y-5">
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
              {tiktok && <TikTokRow {...tiktok} enabled={toTikTok !== null} onOpen={() => { setTiktokOpened((count) => count + 1); tiktokDialog.current?.showModal() }} />}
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
            ) : <p className="text-xs text-ink-muted">{h('nowHint')}</p>}
          </section>
          <div>
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <label htmlFor={`${id}-caption`} className="text-sm font-semibold">{t('finish.caption')}</label>
              <span id={`${id}-count`} className={cx('text-xs tabular-nums', errors.length ? 'font-semibold text-red-700' : 'text-ink-muted')}>{h('count', { count: length.toLocaleString(locale), max: CAPTION_MAX_LENGTH.toLocaleString(locale) })}</span>
            </div>
            <textarea id={`${id}-caption`} rows={5} value={caption} aria-invalid={errors.length > 0 || undefined} aria-describedby={`${id}-count`} onChange={(event) => setCaption(event.target.value)} onBlur={keep} className={cx(FIELD, 'py-2 max-lg:text-base')} />
            {errors.map((line) => <p key={line} role="alert" className="mt-1 text-xs text-red-700">{line}</p>)}
          </div>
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
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" disabled={posting !== null || errors.length > 0} className={cx(SECONDARY, TALL, 'max-sm:flex-1')} onClick={() => void send('draft')}>{posting === 'draft' ? h('saving') : h(planned ? 'saveLoosen' : 'saveDraft')}</button>
          <button type="button" disabled={posting !== null || errors.length > 0 || !somewhere || (when !== 'now' && !at)} className={cx(PRIMARY, TALL, 'max-sm:flex-1')} onClick={() => void send('post')}>{posting === 'post' ? h('saving') : h(when === 'now' ? 'confirmNow' : planned ? 'confirmMove' : 'confirm')}</button>
        </div>
        <p className="text-xs text-ink-muted sm:text-right">{t('finish.rights')}</p>
      </div>
      {tiktok && (
        <TikTokDialog dialogRef={tiktokDialog} opened={tiktokOpened} link={tiktok.link} isOut={false}
          current={toTikTok && { enabled: true, status: 'pending', lastError: null, permalink: null, options: toTikTok }}
          photos={[{ id: 'cover', url: cover?.url ?? file.coverUrl }]} video={{ url: file.url, seconds: file.durationMs / 1000 }} caption={whole}
          onSave={async (options) => { setToTikTok(options); return null }} onRemove={async () => { setToTikTok(null); return null }} />
      )}
    </>
  )
}

export function Posted({ outcome: { kind, at, places }, leave }: { outcome: Outcome; leave: () => void }) {
  const { locale } = useEditor()
  const h = useTranslations('video.halaman')
  const t = useTranslations('video.finish')
  const when = parseWibInput(at)
  const list = new Intl.ListFormat(locale).format(places)
  return (
    <div className="space-y-4 p-5">
      <p role="status" className="flex items-start gap-2 text-sm"><CircleCheck size={18} className="shrink-0 text-mint-ink" aria-hidden="true" />{kind === 'drafted' ? h('schedule.draftedText') : kind === 'sent' ? h('schedule.sentText', { places: list }) : when && h('schedule.scheduledText', { when: slotLabel(when, new Date(), locale), places: list })}</p>
      <div className="flex flex-wrap gap-2">
        {/* A draft has no day, so only the list shows it. */}
        <Link href={kind === 'scheduled' ? `/kalender?bulan=${at.slice(0, 7)}` : '/kalender?tampilan=daftar'} className={cx(PRIMARY, TALL)}>{t('calendar')}</Link>
        <button type="button" className={cx(SECONDARY, TALL)} onClick={leave}>{h('finish.keepEditing')}</button>
      </div>
    </div>
  )
}
