'use client'

import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLayoutEffect, useMemo, useRef, useState, useTransition } from 'react'
import type { IconType } from 'react-icons'
import {
  PiArrowRight, PiArrowSquareOut, PiArrowsClockwise, PiCheckCircle, PiDeviceMobileDuotone, PiDressDuotone, PiFilmSlate, PiFireDuotone, PiForkKnifeDuotone,
  PiGlobeHemisphereEastDuotone, PiLightbulb, PiLockSimple, PiMagnifyingGlass, PiNewspaperDuotone, PiPencilSimple, PiPlantDuotone,
  PiSoccerBallDuotone, PiSparkle, PiStorefrontDuotone, PiTrendUpDuotone, PiX,
} from 'react-icons/pi'
import { LinkIcon } from '@/components/link-icon'
import { TikTokIcon } from '@/components/platform-icons'
import { isTrialLimit, showUpgradeDialog } from '@/components/upgrade-dialog'
import { daysBetween, jakartaDate, MOMENT_ANGLES, type SalesMoment } from '@/lib/sales-moments'
import {
  matchesTrendQuery, sortTrendIdeas, TREND_CATEGORIES, TREND_SORTS,
  type TrendCategory, type TrendIdea, type TrendSort,
} from '@/lib/trend-options'
import { startMomentCarouselAction, startTrendCarouselAction, startTrendReelAction, type StartResult } from './actions'
import { Chip, Failure, relative } from './boost-parts'
import { momentText } from './moment-text'
import { ReelDialog } from './reel-dialog'
import { startTikTokReelAction } from './tiktok-actions'
import { TikTokView, type TikTokTab } from './tiktok-view'

interface IdeasViewProps {
  ideas: TrendIdea[]
  lockedCount: number
  lastRunAt: string | null
  moments: SalesMoment[]
  /** The server's clock, so relative times match between the page and the browser. */
  now: number
  locale: string
  /** What a Reels is written and read in. */
  reelLanguage?: string
  /** The trend list couldn't be read (the reason is in the server log). */
  failed: boolean
  /** Whether this account may use the video editor, so a story can become a Reel too. */
  reels?: boolean
  /** The video project of each story that has a Reels already, or one in the making. */
  reelsMade?: Record<string, string>
  /** What is left of the allowance doesn't cover a Reels. */
  reelsSpent?: boolean
  /** The account's ideas (Disimpan), newest first. */
  saved?: SavedIdea[]
  /** Viral di TikTok, only for who may use it. */
  tiktok?: TikTokTab | null
  /** The tab shown first. */
  initialTab?: Tab
}

export interface SavedIdea { id: string; title: string; scripted: boolean; boosted: boolean }

const TABS = ['trends', 'tiktok', 'moments', 'saved'] as const
type Tab = (typeof TABS)[number]

const CATEGORY_ICON: Record<TrendCategory, IconType> = {
  umkm: PiStorefrontDuotone,
  kuliner: PiForkKnifeDuotone,
  fashion: PiDressDuotone,
  teknologi: PiDeviceMobileDuotone,
  gaya_hidup: PiPlantDuotone,
  viral: PiTrendUpDuotone,
  olahraga: PiSoccerBallDuotone,
  dunia: PiGlobeHemisphereEastDuotone,
  umum: PiNewspaperDuotone,
}

export function IdeasView({ ideas, lockedCount, lastRunAt, moments, now, locale, reelLanguage = locale, failed, reels = false, reelsMade = {}, reelsSpent = false, saved = [], tiktok = null, initialTab = 'trends' }: IdeasViewProps) {
  const t = useTranslations('ideas')
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [category, setCategory] = useState<TrendCategory | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<TrendSort>('smart')
  const [opening, setOpening] = useState<string | null>(null)
  /** Told where it was pressed: at the top of the page it is out of sight for every card but the first. */
  const [failure, setFailure] = useState<{ key: string; text: string } | null>(null)
  const [asking, setAsking] = useState<{ id: string; title: string; tiktok?: { pillarId: string | null } } | null>(null)
  const [, startTransition] = useTransition()

  // Next keeps this page alive while Buat is open, its state included. Leaving it ends the "Menyiapkan…" of the story
  // that was opened, and coming back reads the list again, so that story shows what became of it.
  const left = useRef(false)
  useLayoutEffect(() => {
    if (left.current) router.refresh()
    left.current = false
    return () => {
      left.current = true
      setOpening(null)
      setAsking(null)
    }
  }, [router])

  const shown = useMemo(
    () => sortTrendIdeas(ideas.filter((idea) => (!category || idea.category === category) && matchesTrendQuery(idea, query)), sort, now),
    [ideas, category, query, sort, now],
  )

  function open(key: string, start: () => Promise<StartResult>) {
    if (opening) return
    setOpening(key)
    setFailure(null)
    startTransition(async () => {
      const result = await start()
      if ('href' in result) {
        router.push(result.href)
        return
      }
      if (isTrialLimit(result.error)) {
        setAsking(null)
        void showUpgradeDialog((href) => router.push(href))
      } else setFailure({ key, text: result.error })
      setOpening(null)
    })
  }

  const updated = tab === 'tiktok' && tiktok ? tiktok.lastRunAt : lastRunAt
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-zinc-900">
            <PiFireDuotone size={26} aria-hidden="true" className="text-accent" />{t('page.title')}
          </h1>
          <p className="mt-1 text-sm font-medium text-ink">{t('page.tagline')}</p>
          <p className="mt-1 text-sm text-ink-muted">{t('page.description')}</p>
        </div>
        <div className="flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:w-auto sm:flex-col sm:items-end">
          {reels && (
            <Link href="/video" className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-hairline bg-white px-3 text-sm font-semibold text-ink hover:border-accent/50 max-sm:order-2 max-sm:h-11">
              <PiFilmSlate size={16} aria-hidden="true" className="text-accent" />{t('reel.mine')}
            </Link>
          )}
          <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
            <PiArrowsClockwise size={14} aria-hidden="true" />
            {updated ? t('page.updated', { time: relative(updated, now, locale) }) : t('page.updatedNever')}
          </p>
        </div>
      </header>

      <div className="border-b border-hairline">
        <div data-tour="boost-tab" role="tablist" aria-label={t('page.title')} className="-mb-px flex max-w-full gap-1 overflow-x-auto">
          {TABS.filter((item) => item !== 'tiktok' || tiktok).map((item) => (
            <button key={item} type="button" role="tab" id={`boost-tab-${item}`} data-tour={`boost-tab-${item}`} aria-selected={tab === item} aria-controls="boost-panel"
              onClick={() => setTab(item)}
              className={`min-h-11 shrink-0 border-b-2 px-3 text-sm font-semibold transition-colors ${
                tab === item ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}>
              {item === 'tiktok' && <TikTokIcon size={16} className="mr-1.5 inline-block align-[-3px]" />}
              {t(`tabs.${item}`)}
              {item === 'saved' && saved.length > 0 && <span className="ml-1.5 text-xs font-medium text-ink-muted tabular-nums">{saved.length}</span>}
            </button>
          ))}
        </div>
      </div>

      <div id="boost-panel" role="tabpanel" aria-labelledby={`boost-tab-${tab}`} className="space-y-6">
      {tab === 'moments' && (moments.length > 0
        ? <Moments moments={moments} now={now} opening={opening} failure={failure} onOpen={open} />
        : <p className="rounded-xl border border-dashed border-hairline bg-white px-4 py-8 text-center text-sm text-ink-muted">{t('empty.moments')}</p>)}

      {tab === 'saved' && <Saved saved={saved} />}

      {reels && reelsSpent && (tab === 'tiktok' ? tiktok?.trends.length : tab === 'trends' && shown.length) ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p><span className="font-semibold">{t('reel.spent')}</span> {t('reel.spentText')}</p>
          <Link href="/langganan" className="font-semibold underline underline-offset-2">{t('reel.options')}</Link>
        </div>
      ) : null}

      {tab === 'tiktok' && tiktok && (
        <TikTokView tab={tiktok} now={now} locale={locale} opening={opening} failure={failure} reelsMade={reelsMade} reelsSpent={reelsSpent} onOpen={open}
          onReel={(trend) => { setFailure(null); setAsking({ id: trend.id, title: trend.title, tiktok: { pillarId: trend.pillarId } }) }} />
      )}

      {tab === 'trends' && <>
      {failed && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{t('page.loadFailed')}</p>}

      {ideas.length > 0 && (
        <div className="space-y-3">
          <div role="group" aria-label={t('filters.categories')} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <Chip active={category === null} onClick={() => setCategory(null)}>{t('filters.all')}</Chip>
            {/* Every category, also on the free plan: an empty one says so (and why, for a free account). */}
            {TREND_CATEGORIES.map((item) => {
              const Icon = CATEGORY_ICON[item]
              return (
                <Chip key={item} active={category === item} onClick={() => setCategory(item)}>
                  <Icon size={16} aria-hidden="true" className={category === item ? '' : 'text-accent'} /> {t(`filters.category.${item}`)}
                </Chip>
              )
            })}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative flex-1">
              <span className="sr-only">{t('filters.searchLabel')}</span>
              <PiMagnifyingGlass size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-muted" />
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('filters.search')}
                className="h-10 w-full rounded-lg border border-hairline bg-white pr-3 pl-9 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none" />
            </label>
            <label className="sm:w-48">
              <span className="sr-only">{t('filters.sort')}</span>
              <select value={sort} onChange={(event) => setSort(event.target.value as TrendSort)}
                className="h-10 w-full rounded-lg border border-hairline bg-white px-3 text-sm text-ink focus:border-accent focus:outline-none">
                {TREND_SORTS.map((item) => <option key={item} value={item}>{t(`filters.sorts.${item}`)}</option>)}
              </select>
            </label>
          </div>
        </div>
      )}

      {/* auto-rows-fr: every row is as high as the tallest, so all the cards are one size. */}
      {shown.length > 0 ? (
        <ul className="grid auto-rows-fr gap-x-5 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((idea) => (
            <li key={idea.id} className="min-w-0">
              <IdeaCard idea={idea} now={now} locale={locale} opening={opening === idea.id} disabled={opening !== null}
                failure={failure?.key === idea.id ? failure.text : null}
                onMake={() => open(idea.id, () => startTrendCarouselAction(idea.id))}
                reel={reels ? { projectId: reelsMade[idea.id] ?? null, spent: reelsSpent, onAsk: () => { setFailure(null); setAsking(idea) } } : null} />
            </li>
          ))}
        </ul>
      ) : (
        !failed && (
          <p className="rounded-xl border border-dashed border-hairline bg-white px-4 py-8 text-center text-sm text-ink-muted">
            {/* A free account filters only its few open ideas, so "nothing matches" alone would mislead. */}
            {ideas.length === 0 ? t('empty.none') : lockedCount > 0 ? t('empty.filteredFree') : t('empty.filtered')}
          </p>
        )
      )}

      {lockedCount > 0 && (
        <section className="rounded-xl border border-dashed border-accent/40 bg-accent-soft/30 px-4 py-6 text-center">
          <PiLockSimple size={22} aria-hidden="true" className="mx-auto text-accent" />
          <h2 className="mt-2 text-base font-semibold text-ink">{t('locked.title', { count: lockedCount })}</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-muted">{t('locked.body')}</p>
          <Link href="/langganan" className="mt-4 inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-deep">
            {t('locked.cta')}
          </Link>
        </section>
      )}
      </>}
      </div>

      <p className="text-xs text-ink-muted">{t(tab === 'tiktok' ? 'tiktok.note' : 'note')}</p>
      {asking && (
        <ReelDialog key={asking.id} idea={asking} language={reelLanguage} busy={opening === `reel-${asking.id}`} failure={failure?.key === `reel-${asking.id}` ? failure.text : null} onClose={() => setAsking(null)}
          tiktok={asking.tiktok && { pillars: tiktok?.pillars ?? [], pillarId: asking.tiktok.pillarId }}
          onMake={(voice, music, textStyle, pillarId, length) => open(`reel-${asking.id}`, () => (asking.tiktok
            ? startTikTokReelAction(asking.id, { voice, music, textStyle, length, pillarId, rights: true })
            : startTrendReelAction(asking.id, voice, music, textStyle, length)))} />
      )}
    </div>
  )
}

/** Disimpan: the account's ideas, each opening in Buat (a Boost one in Boost mode). */
function Saved({ saved }: { saved: SavedIdea[] }) {
  const t = useTranslations('ideas')
  if (saved.length === 0) {
    return <p className="rounded-xl border border-dashed border-hairline bg-white px-4 py-8 text-center text-sm text-ink-muted">{t('empty.saved')}</p>
  }
  return (
    <ul className="divide-y divide-hairline rounded-xl border border-hairline bg-white">
      {saved.map((idea) => (
        <li key={idea.id}>
          <Link href={`/buat?ide=${idea.id}`} className="flex min-h-12 items-center gap-3 px-4 py-2.5 text-sm hover:bg-zinc-50">
            {idea.boosted
              ? <PiFireDuotone size={18} aria-label={t('saved.boosted')} className="shrink-0 text-accent" />
              : <PiLightbulb size={18} aria-hidden="true" className="shrink-0 text-ink-muted" />}
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{idea.title}</span>
            <span className="shrink-0 text-xs text-ink-muted">{idea.scripted ? t('saved.scripted') : t('saved.noScript')}</span>
            <LinkIcon size={16}><PiArrowRight size={14} aria-hidden="true" className="shrink-0 text-ink-muted" /></LinkIcon>
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Moments({ moments, now, opening, failure, onOpen }: {
  moments: SalesMoment[]; now: number; opening: string | null; failure: { key: string; text: string } | null; onOpen: (key: string, start: () => Promise<StartResult>) => void
}) {
  const t = useTranslations('ideas')
  const locale = useLocale()
  const today = jakartaDate(new Date(now))
  // A moment opens its three angles first; the picked angle becomes the idea.
  const [picked, setPicked] = useState<string | null>(null)
  const chosen = moments.find((moment) => `${moment.key}-${moment.date}` === picked)
  const chosenText = chosen && momentText(t, chosen, locale)
  return (
    <section aria-labelledby="moments-heading">
      <h2 id="moments-heading" className="mb-2 text-xs font-semibold tracking-wide text-ink-muted uppercase">{t('moments.heading')}</h2>
      <ul className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {moments.map((moment) => {
          const key = `${moment.key}-${moment.date}`
          const text = momentText(t, moment, locale)
          return (
            <li key={key} className="shrink-0">
              <button type="button" disabled={opening !== null} title={text.prompt}
                aria-expanded={picked === key} aria-controls={picked === key ? 'moment-angles' : undefined}
                onClick={() => setPicked(picked === key ? null : key)}
                className={`group flex items-center gap-2.5 rounded-xl border bg-white py-2 pr-3 pl-2.5 text-left transition hover:border-accent/50 hover:shadow-sm disabled:opacity-60 ${
                  picked === key ? 'border-accent' : 'border-hairline'}`}>
                <span aria-hidden="true" className="text-xl">{moment.emoji}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold whitespace-nowrap text-ink">{text.name}</span>
                  <span className="block text-xs whitespace-nowrap text-ink-muted">
                    {t('moments.inDays', { days: daysBetween(today, moment.date), date: text.shortDate })}
                    {moment.approximate && ` · ${t('moments.approximate')}`}
                  </span>
                </span>
                <PiArrowRight size={16} aria-hidden="true"
                  className={`text-ink-muted transition group-hover:text-accent ${picked === key ? 'rotate-90 text-accent' : 'group-hover:translate-x-0.5'}`} />
              </button>
            </li>
          )
        })}
      </ul>
      {chosen && chosenText && (
        <div id="moment-angles" className="mt-2 rounded-xl border border-accent/30 bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-ink">
              <span aria-hidden="true">{chosen.emoji}</span> {chosenText.name} · {t('moments.choose')}
            </h3>
            <button type="button" onClick={() => setPicked(null)} aria-label={t('moments.close')}
              className="rounded-md p-1 text-ink-muted hover:bg-zinc-100 hover:text-ink">
              <PiX size={16} aria-hidden="true" />
            </button>
          </div>
          <ul className="mt-2 grid gap-2 sm:grid-cols-3">
            {MOMENT_ANGLES.map((angle) => {
              const key = `${picked}-${angle}`
              return (
                <li key={angle}>
                  <button type="button" disabled={opening !== null} aria-label={t('moments.open', { prompt: chosenText.angles[angle] })}
                    onClick={() => onOpen(key, () => startMomentCarouselAction(chosen.key, chosen.date, angle))}
                    className="group flex h-full w-full items-start gap-2 rounded-lg border border-hairline px-3 py-2.5 text-left text-sm text-ink transition hover:border-accent/50 hover:bg-accent-soft/30 disabled:opacity-60">
                    <span className="flex-1">{chosenText.angles[angle]}</span>
                    {opening === key
                      ? <PiArrowsClockwise size={16} aria-hidden="true" className="mt-0.5 shrink-0 animate-spin text-accent" />
                      : <PiSparkle size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-ink-muted group-hover:text-accent" />}
                  </button>
                </li>
              )
            })}
          </ul>
          {failure && MOMENT_ANGLES.some((angle) => failure.key === `${picked}-${angle}`) && <Failure text={failure.text} />}
        </div>
      )}
    </section>
  )
}

const REEL = 'mt-2 flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-hairline bg-white px-3 text-sm font-semibold text-ink hover:border-accent/50 hover:bg-accent-soft/30 disabled:opacity-60'

/**
 * A story as the cover of the carousel it becomes: the photo, the headline on the white panel Boost covers have, and
 * the next slides waiting behind it. Title and photo have a fixed share, so the covers match whatever the story.
 */
function IdeaCard({ idea, now, locale, opening, disabled, failure, onMake, reel }: {
  idea: TrendIdea; now: number; locale: string; opening: boolean; disabled: boolean; failure: string | null; onMake: () => void
  reel: { projectId: string | null; spent: boolean; onAsk: () => void } | null
}) {
  const t = useTranslations('ideas')
  // An outlet's thumbnail can be gone or refused; the cover then shows the category's icon, as for a story without one.
  const [broken, setBroken] = useState(false)
  const photo = broken ? null : idea.imageUrl
  const Icon = CATEGORY_ICON[idea.category]
  const score = t('card.score', { score: idea.score })
  const done = idea.work ? idea.work.done : idea.made
  // The whole cover follows its headline: this ::after lies over it, under the source link.
  const headline = 'line-clamp-3 text-left group-hover:text-accent-deep after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:rounded-2xl focus-visible:after:ring-3 focus-visible:after:ring-accent focus-visible:after:ring-inset'
  return (
    <article data-tour="boost-kartu" className="group relative flex h-full flex-col pr-3">
      <div className="relative">
        <span aria-hidden="true" className="absolute inset-y-5 -right-3 w-10 rounded-2xl bg-accent-soft/60 transition-transform duration-300 ease-out group-hover:translate-x-1 motion-reduce:transition-none" />
        <span aria-hidden="true" className="absolute inset-y-2.5 -right-1.5 w-10 rounded-2xl bg-[#d3ccff] transition-transform duration-300 ease-out group-hover:translate-x-0.5 motion-reduce:transition-none" />
        <div className="relative isolate overflow-hidden rounded-2xl border border-hairline bg-[#f3f1ff]">
          <div className="relative -z-10 aspect-[3/2] overflow-hidden bg-accent-soft">
            {photo ? (
              // The outlet's own thumbnail from its server, as its feed offers it: next/image would proxy and store it.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
                onError={() => setBroken(true)} className="absolute inset-0 size-full object-cover object-[50%_30%]" />
            ) : (
              <Icon size={56} aria-hidden="true" className="absolute inset-x-0 top-[28%] mx-auto text-accent/60" />
            )}
            {(done || idea.work) && (
              <span className={`absolute top-3 left-3 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
                done ? 'bg-mint text-mint-ink' : 'bg-white text-ink'}`}>
                {done ? <PiCheckCircle size={14} aria-hidden="true" /> : <PiPencilSimple size={14} aria-hidden="true" />}
                {done ? t('card.made') : t('card.draft')}
              </span>
            )}
          </div>
          <div className="-mt-12 px-3">
            <p className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-accent-deep ${photo ? 'bg-accent-soft' : 'bg-white'}`}>
              <Icon size={14} aria-hidden="true" />{t(`filters.category.${idea.category}`)}
            </p>
            <h3 className="mt-1.5 flex h-[5.75rem] items-center rounded-xl bg-white px-3.5 py-3 font-display text-[17px] leading-[1.3] font-semibold tracking-tight text-ink">
              {idea.work
                ? <Link href={idea.work.href} className={headline}>{idea.title}</Link>
                : <button type="button" onClick={onMake} disabled={disabled} className={headline}>{idea.title}</button>}
            </h3>
          </div>
          <div className="flex h-11 items-center justify-between gap-3 px-4 text-xs text-ink-muted">
            <p className="flex min-w-0 items-center gap-1">
              <a href={idea.url} target="_blank" rel="noopener noreferrer nofollow" title={t('card.source', { source: idea.source })}
                className="relative z-10 inline-flex min-h-9 min-w-0 items-center gap-1 font-medium underline-offset-2 hover:text-ink hover:underline">
                <span className="truncate">{idea.source}</span><PiArrowSquareOut size={13} aria-hidden="true" className="shrink-0" />
              </a>
              <span className="shrink-0">· {relative(idea.publishedAt, now, locale)}</span>
            </p>
            <span title={score} aria-label={score} className="shrink-0 font-semibold text-accent-deep tabular-nums">{t('card.fit', { score: idea.score })}</span>
          </div>
        </div>
      </div>
      <p className="mt-3 px-1 text-sm leading-relaxed text-ink">
        <span className="font-semibold text-accent-deep">{t('card.idea')}:</span> {idea.angle}
      </p>
      <div className="relative z-10 mt-auto pt-3">
        {idea.work ? (
          <Link href={idea.work.href}
            className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-white px-3 text-sm font-semibold text-accent-deep hover:border-accent hover:bg-accent-soft/40">
            {idea.work.done ? t('card.open') : t('card.continue')}<PiArrowRight size={16} aria-hidden="true" />
          </Link>
        ) : (
          <button data-tour="boost-tombol" type="button" onClick={onMake} disabled={disabled}
            className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-white hover:bg-accent-deep disabled:opacity-60">
            {opening ? <PiArrowsClockwise size={16} aria-hidden="true" className="animate-spin" /> : <PiSparkle size={16} aria-hidden="true" />}
            {opening ? t('card.making') : t('card.make')}
          </button>
        )}
        {reel?.projectId ? (
          <Link href={`/video/${reel.projectId}`} className={REEL}>{t('card.reelOpen')}<PiArrowRight size={16} aria-hidden="true" /></Link>
        ) : reel && (
          <button type="button" onClick={reel.onAsk} disabled={disabled || reel.spent} aria-haspopup="dialog" className={REEL}>
            <PiFilmSlate size={16} aria-hidden="true" className="text-accent" />{t('card.reel')}
          </button>
        )}
        {failure && <Failure text={failure} />}
      </div>
    </article>
  )
}
