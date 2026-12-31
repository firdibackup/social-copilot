'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useState, useTransition } from 'react'
import { PiFilmStrip, PiWarningCircle } from 'react-icons/pi'
import { MediaImage } from '@/components/media-image'
import { PlatformBadge } from '@/components/platform-badge'
import { TikTokIcon } from '@/components/platform-icons'
import { showUpgradeDialog } from '@/components/upgrade-dialog'
import { errorCode, videoApi } from '@/lib/video/client'
import type { PlannedReel } from '@/lib/video/reel-plan'

export const Spinner = ({ className }: { className: string }) => (
  <span aria-hidden="true" className={`shrink-0 animate-spin rounded-full border-accent/25 border-t-accent motion-reduce:animate-none ${className}`} />
)

const BUTTON = 'inline-flex min-h-11 items-center rounded-lg border border-hairline bg-white px-3 text-sm font-medium text-ink transition-colors duration-150 hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 md:min-h-9'

interface PlannedCardProps {
  reel: PlannedReel
  label: string
  /** When it goes out, in words. */
  when: string
  /** Why it didn't work out. */
  reason: string | null
}

/** One Reels on its way to the schedule: how far its video is, or what went wrong and what can be done about it. */
export function PlannedCard({ reel: { jobId, projectId, coverUrl, state, progress, platforms }, label, when, reason }: PlannedCardProps) {
  const t = useTranslations('calendar.planned')
  const router = useRouter()
  const [busy, startTransition] = useTransition()
  const [failed, setFailed] = useState(false)
  const isFailed = state === 'failed'

  const act = (method: 'POST' | 'DELETE') => {
    if (method === 'DELETE' && !isFailed && !window.confirm(t('confirmCancel'))) return
    setFailed(false)
    startTransition(async () => {
      try {
        await videoApi(`jobs/${jobId}`, { method })
        router.refresh()
      } catch (cause) {
        if (errorCode(cause) === 'trial') return void showUpgradeDialog(router.push)
        setFailed(true)
      }
    })
  }

  return (
    <li className="flex flex-wrap items-center gap-3 p-3">
      {coverUrl ? <MediaImage src={coverUrl} className="h-16 w-9 shrink-0 rounded-md bg-zinc-100 object-cover" /> : (
        <span className="grid h-16 w-9 shrink-0 place-items-center rounded-md bg-zinc-100 text-zinc-400"><PiFilmStrip size={18} aria-hidden="true" /></span>
      )}
      <div className="min-w-0 flex-1 basis-52">
        <p className="truncate text-sm font-medium text-ink">{label}</p>
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
          {when}
          <PlatformBadge instagram={platforms.instagram} threads={platforms.threads} />
          {platforms.tiktok && <span title="TikTok"><TikTokIcon size={11} /><span className="sr-only">TikTok</span></span>}
        </p>
        {isFailed ? (
          <p className="mt-1.5 flex items-start gap-1.5 text-xs text-red-700"><PiWarningCircle size={15} className="mt-px shrink-0" aria-hidden="true" /><span><strong className="font-semibold">{t(progress >= 100 ? 'failedPlace' : 'failed')}.</strong> {reason}</span></p>
        ) : (
          <>
            <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-accent-deep"><Spinner className="size-3 border-2" />{t(state, { percent: progress })}</p>
            <div role="progressbar" aria-label={t('progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="mt-1.5 h-1.5 max-w-md overflow-hidden rounded-full bg-accent-soft">
              <div className="h-full rounded-full bg-accent transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${Math.max(4, progress)}%` }} />
            </div>
          </>
        )}
        {failed && <p role="alert" className="mt-1 text-xs text-red-700">{t('actionFailed')}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {isFailed && <button type="button" disabled={busy} onClick={() => act('POST')} className={BUTTON}>{t('retry')}</button>}
        <Link href={`/video/${projectId}`} className={BUTTON}>{t('open')}</Link>
        <button type="button" disabled={busy} onClick={() => act('DELETE')} className={BUTTON}>{t(isFailed ? 'remove' : 'cancel')}</button>
      </div>
    </li>
  )
}
