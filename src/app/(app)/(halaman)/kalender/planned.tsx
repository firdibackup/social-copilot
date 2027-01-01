import { getLocale, getTranslations } from 'next-intl/server'
import Link from 'next/link'
import { PiWarningCircle } from 'react-icons/pi'
import { LiveRefresh } from '@/components/live-refresh'
import { formatDateTime, formatTime } from '@/lib/format'
import type { Post } from '@/lib/posts'
import type { PlannedReel } from '@/lib/video/reel-plan'
import { PlannedCard, Spinner } from './planned-card'

const labelOf = ({ title, caption }: PlannedReel) => title || caption.split('\n', 1)[0].trim()

/** Planned Reels stand for the posts they become or replace, until those are out. */
export function withoutPlanned(posts: Post[], planned: PlannedReel[]): Post[] {
  const hidden = new Set(planned.flatMap((reel) => reel.postIds))
  return posts.filter((post) => !hidden.has(post.id))
}

/** The times planned Reels will go out at. One that failed keeps no place. */
export const plannedTimes = (planned: PlannedReel[]) => planned.flatMap((reel) => (reel.at && reel.state !== 'failed' ? [new Date(reel.at)] : []))

/** Above the calendar in every view: the Reels whose video is still being made. */
export async function PlannedReels({ planned }: { planned: PlannedReel[] }) {
  if (!planned.length) return null
  const [t, errors, locale] = await Promise.all([getTranslations('calendar.planned'), getTranslations('video.errors'), getLocale()])
  const isMoving = planned.some((reel) => reel.state !== 'failed')
  return (
    <section aria-label={t('title')} className="overflow-hidden rounded-xl border border-accent/30 bg-white">
      {isMoving && <LiveRefresh everyMs={5000} />}
      <div className="bg-accent-soft px-3 py-2">
        <h2 className="text-sm font-semibold text-ink">{t('title')} <span className="font-normal text-ink-muted tabular-nums">{planned.length}</span></h2>
        {isMoving && <p className="text-xs text-ink-muted">{t('hint')}</p>}
      </div>
      <ul className="divide-y divide-zinc-100">
        {planned.map((reel) => (
          <PlannedCard key={reel.jobId} reel={reel} label={labelOf(reel) || t('untitled')}
            when={reel.now ? t('now') : reel.at ? t('at', { when: formatDateTime(new Date(reel.at), locale) }) : t('draft')} reason={reel.error && errors(reel.error)} />
        ))}
      </ul>
    </section>
  )
}

/** In a day of the month or the week. */
export async function PlannedChip({ reel }: { reel: PlannedReel }) {
  const [t, locale] = await Promise.all([getTranslations('calendar.planned'), getLocale()])
  const isFailed = reel.state === 'failed'
  const label = labelOf(reel) || t('untitled')
  return (
    <Link href={`/video/${reel.projectId}`} title={t(isFailed ? 'chipFailed' : 'chip', { title: label })} className={`flex min-h-6 items-center gap-1.5 rounded-md px-1 py-0.5 text-xs ${isFailed ? 'bg-red-50 text-red-700 hover:bg-red-100' : 'bg-accent-soft text-accent-deep hover:bg-accent/15'}`}>
      {isFailed ? <PiWarningCircle size={13} className="shrink-0" aria-hidden="true" /> : <Spinner className="size-3 border-2" />}
      <span className="tabular-nums">{reel.at && formatTime(new Date(reel.at), locale)}</span>
      <span className="truncate">{label}</span>
    </Link>
  )
}
