'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { PiArrowRight, PiArrowSquareOut, PiArrowsClockwise, PiCheckCircle, PiEyeSlash, PiFilmSlate, PiHeartFill, PiSparkle } from 'react-icons/pi'
import { likesPerHour, type TikTokTrendCard, type TikTokTrendList } from '@/lib/tiktok-trend-options'
import { TikTokIcon } from '@/components/platform-icons'
import type { StartResult } from './actions'
import { Chip, Failure, relative } from './boost-parts'
import { hideTikTokAction, startTikTokCarouselAction } from './tiktok-actions'

export interface TikTokTab extends TikTokTrendList {
  pillars: { id: string; name: string }[]
  failed: boolean
}

const BUTTON = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold disabled:opacity-60'

/** Viral di TikTok: the films that are liked fastest now, with the brand's pillar each one fits. */
export function TikTokView({ tab, now, locale, opening, failure, reelsMade, reelsSpent, onOpen, onReel }: {
  tab: TikTokTab; now: number; locale: string; opening: string | null; failure: { key: string; text: string } | null
  reelsMade: Record<string, string>; reelsSpent: boolean; onOpen: (key: string, start: () => Promise<StartResult>) => void; onReel: (trend: TikTokTrendCard) => void
}) {
  const t = useTranslations('ideas.tiktok')
  const router = useRouter()
  /** A pillar's id, '' for the trends that fit none. */
  const [pillar, setPillar] = useState<string | null>(null)
  const [hidden, setHidden] = useState<Record<string, boolean>>({})
  const [hideFailure, setHideFailure] = useState<{ key: string; text: string } | null>(null)
  const [matching, setMatching] = useState<'idle' | 'busy' | 'failed'>('idle')
  const unmatched = tab.pillars.length > 0 && tab.trends.some((trend) => !trend.matched)
  const asked = useRef(false)

  async function match() {
    asked.current = true
    setMatching('busy')
    try {
      // Bounded: a list has at most 60 trends, 30 a question.
      for (let round = 0; round < 3; round++) {
        const answer = await fetch('/api/boost/tiktok', { method: 'POST' })
        if (!answer.ok) throw new Error(String(answer.status))
        router.refresh()
        if (!((await answer.json()) as { left: number }).left) break
      }
      setMatching('idle')
    } catch {
      setMatching('failed')
    }
  }
  useEffect(() => {
    // Once per visit: a question that fails waits for the button.
    if (unmatched && !asked.current) void match()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unmatched])

  async function hide(trend: TikTokTrendCard, put: boolean) {
    setHidden((all) => ({ ...all, [trend.id]: put }))
    setHideFailure(null)
    const { error } = await hideTikTokAction(trend.id, put).catch(() => ({ error: t('hideFailed') }))
    if (error) {
      setHidden((all) => ({ ...all, [trend.id]: !put }))
      setHideFailure({ key: trend.id, text: error })
    }
  }

  const shown = tab.trends.filter((trend) => pillar === null || (pillar === '' ? trend.matched && !trend.pillarId : trend.pillarId === pillar))
  return (
    <>
      {tab.failed && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{t('loadFailed')}</p>}
      <div className="space-y-3">
        <p className="max-w-3xl text-sm text-ink-muted">{t('about')}</p>
        {tab.pillars.length > 0 ? (
          <div role="group" aria-label={t('pillars')} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <Chip active={pillar === null} onClick={() => setPillar(null)}>{t('all')}</Chip>
            {tab.pillars.map(({ id, name }) => <Chip key={id} active={pillar === id} onClick={() => setPillar(id)}>{name}</Chip>)}
            <Chip active={pillar === ''} onClick={() => setPillar('')}>{t('noPillar')}</Chip>
          </div>
        ) : (
          <p className="rounded-xl border border-hairline bg-white px-4 py-3 text-sm text-ink">
            {t('noStrategy')} <Link href="/brand" className="font-semibold text-accent-deep underline underline-offset-2">{t('toBrand')}</Link>
          </p>
        )}
        <div role="status">
          {matching === 'busy' && (
            <p className="inline-flex items-center gap-1.5 text-sm text-ink-muted">
              <PiArrowsClockwise size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />{t('matching')}
            </p>
          )}
          {matching === 'failed' && (
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-amber-900">
              {t('matchFailed')}<button type="button" onClick={() => void match()} className="min-h-11 font-semibold underline underline-offset-2">{t('retry')}</button>
            </p>
          )}
        </div>
      </div>

      {shown.length > 0 ? (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((trend) => (
            <li key={trend.id} className="min-w-0">
              {hidden[trend.id] ? (
                <div className="flex h-full min-h-24 items-center justify-between gap-3 rounded-2xl border border-dashed border-hairline bg-white px-4 text-sm text-ink-muted">
                  <span className="line-clamp-2 min-w-0">{t('hidden', { title: trend.title })}</span>
                  <button type="button" onClick={() => void hide(trend, false)} className="min-h-11 shrink-0 font-semibold text-accent-deep underline underline-offset-2">{t('undo')}</button>
                </div>
              ) : (
                <TikTokCard trend={trend} now={now} locale={locale} pillar={tab.pillars.find(({ id }) => id === trend.pillarId)?.name ?? null}
                  opening={opening === trend.id} disabled={opening !== null} projectId={reelsMade[trend.id] ?? null} spent={reelsSpent}
                  failure={failure?.key === trend.id ? failure.text : hideFailure?.key === trend.id ? hideFailure.text : null}
                  onReel={() => onReel(trend)} onCarousel={() => onOpen(trend.id, () => startTikTokCarouselAction(trend.id))} onHide={() => void hide(trend, true)} />
              )}
            </li>
          ))}
        </ul>
      ) : !tab.failed && (
        <p className="rounded-xl border border-dashed border-hairline bg-white px-4 py-8 text-center text-sm text-ink-muted">
          {tab.trends.length === 0 ? t('empty') : matching === 'busy' ? t('matching') : t('emptyPillar')}
        </p>
      )}
    </>
  )
}

function TikTokCard({ trend, now, locale, pillar, opening, disabled, projectId, spent, failure, onReel, onCarousel, onHide }: {
  trend: TikTokTrendCard; now: number; locale: string; pillar: string | null; opening: boolean; disabled: boolean; projectId: string | null; spent: boolean
  failure: string | null; onReel: () => void; onCarousel: () => void; onHide: () => void
}) {
  const t = useTranslations('ideas.tiktok')
  // TikTok's covers are signed links that end by themselves; its logo then stands in.
  const [broken, setBroken] = useState(false)
  const short = new Intl.NumberFormat(locale === 'en' ? 'en' : 'id', { notation: 'compact', maximumFractionDigits: 1 })
  return (
    <article className="flex h-full flex-col rounded-2xl border border-hairline bg-white p-3">
      <div className="flex gap-3">
        <a href={trend.url} target="_blank" rel="noopener noreferrer nofollow" aria-label={t('watch', { maker: trend.maker })}
          className="relative block aspect-[9/16] w-28 shrink-0 self-start overflow-hidden rounded-xl bg-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          {trend.thumbUrl && !broken ? (
            // TikTok's own cover from its server: next/image would proxy and store it.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={trend.thumbUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="absolute inset-0 size-full object-cover" />
          ) : <TikTokIcon size={36} className="absolute inset-0 m-auto text-white" />}
          {trend.made && (
            <span className="absolute inset-x-1.5 top-1.5 inline-flex items-center justify-center gap-1 rounded-full bg-mint px-1.5 py-1 text-[11px] font-semibold text-mint-ink">
              <PiCheckCircle size={13} aria-hidden="true" />{t('made')}
            </span>
          )}
        </a>
        <div className="min-w-0 flex-1">
          <p className="flex items-start justify-between gap-1">
            <span className={`mt-1 rounded-lg px-2 py-1 text-xs font-semibold break-words ${pillar ? 'bg-accent-soft text-accent-deep' : 'bg-zinc-100 text-ink-muted'}`}>
              {pillar ?? (trend.matched ? t('noPillar') : t('general'))}
            </span>
            <button type="button" onClick={onHide} disabled={disabled} aria-label={t('hideOne', { title: trend.title })} title={t('hide')}
              className="-mt-1 -mr-1 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink">
              <PiEyeSlash size={18} aria-hidden="true" />
            </button>
          </p>
          <h3 className="mt-1.5 line-clamp-4 font-display text-[17px] leading-[1.3] font-semibold tracking-tight text-ink">{trend.title}</h3>
          <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1 font-semibold text-ink"><PiHeartFill size={13} aria-hidden="true" className="text-accent" />{t('likes', { count: short.format(trend.likes) })}</span>
            <span className="font-semibold text-accent-deep">{t('perHour', { count: short.format(likesPerHour(trend)) })}</span>
          </p>
          <a href={trend.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-h-9 max-w-full items-center gap-1 text-xs font-medium text-ink-muted underline-offset-2 hover:text-ink hover:underline">
            <span className="truncate">@{trend.maker} · {relative(trend.postedAt, now, locale)}</span><PiArrowSquareOut size={13} aria-hidden="true" className="shrink-0" />
          </a>
        </div>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-ink">{trend.summary}</p>
      <p className="mt-2 text-sm leading-relaxed text-ink"><span className="font-semibold text-accent-deep">{t('angle')}:</span> {trend.angle}</p>
      <div className="mt-auto grid gap-2 pt-3 min-[420px]:grid-cols-2">
        {projectId ? (
          <Link href={`/video/${projectId}`} className={`${BUTTON} border border-accent/40 bg-white text-accent-deep hover:bg-accent-soft/40`}>{t('openReel')}<PiArrowRight size={16} aria-hidden="true" /></Link>
        ) : (
          <button type="button" onClick={onReel} disabled={disabled || spent} aria-haspopup="dialog" className={`${BUTTON} bg-accent text-white hover:bg-accent-deep`}>
            <PiFilmSlate size={16} aria-hidden="true" />{t('reel')}
          </button>
        )}
        <button type="button" onClick={onCarousel} disabled={disabled} className={`${BUTTON} border border-hairline bg-white text-ink hover:border-accent/50 hover:bg-accent-soft/30`}>
          {opening ? <PiArrowsClockwise size={16} aria-hidden="true" className="animate-spin motion-reduce:animate-none" /> : <PiSparkle size={16} aria-hidden="true" className="text-accent" />}
          {t(opening ? 'opening' : 'carousel')}
        </button>
      </div>
      {failure && <Failure text={failure} />}
    </article>
  )
}
