'use client'

import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useMemo, useState, useTransition } from 'react'
import { PiArrowRight, PiArrowSquareOut, PiArrowsClockwise, PiCheckCircle, PiFireDuotone, PiLightbulb, PiLockSimple, PiMagnifyingGlass, PiSparkle, PiX } from 'react-icons/pi'
import { daysBetween, jakartaDate, MOMENT_ANGLES, type SalesMoment } from '@/lib/sales-moments'
import {
  matchesTrendQuery, sortTrendIdeas, TREND_CATEGORIES, TREND_CATEGORY_EMOJI, TREND_SORTS,
  type TrendCategory, type TrendIdea, type TrendSort,
} from '@/lib/trend-options'
import { startMomentCarouselAction, startTrendCarouselAction, type StartResult } from './actions'
import { momentText } from './moment-text'

interface IdeasViewProps {
  ideas: TrendIdea[]
  lockedCount: number
  lastRunAt: string | null
  moments: SalesMoment[]
  /** The server's clock, so relative times match between the page and the browser. */
  now: number
  locale: string
  /** The trend list couldn't be read (the reason is in the server log). */
  failed: boolean
  /** The account's ideas (Disimpan), newest first. */
  saved?: SavedIdea[]
  /** The tab shown first. */
  initialTab?: Tab
}

export interface SavedIdea { id: string; title: string; scripted: boolean; boosted: boolean }

const TABS = ['trends', 'moments', 'saved'] as const
type Tab = (typeof TABS)[number]

function relative(iso: string, now: number, locale: string): string {
  const minutes = Math.round((new Date(iso).getTime() - now) / 60_000)
  const format = new Intl.RelativeTimeFormat(locale === 'en' ? 'en' : 'id', { numeric: 'auto', style: 'short' })
  if (Math.abs(minutes) < 60) return format.format(Math.min(0, minutes), 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return format.format(hours, 'hour')
  return format.format(Math.round(hours / 24), 'day')
}

export function IdeasView({ ideas, lockedCount, lastRunAt, moments, now, locale, failed, saved = [], initialTab = 'trends' }: IdeasViewProps) {
  const t = useTranslations('ideas')
  const router = useRouter()
  const [tab, setTab] = useState<Tab>(initialTab)
  const [category, setCategory] = useState<TrendCategory | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<TrendSort>('smart')
  const [opening, setOpening] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [, startTransition] = useTransition()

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
      setFailure(result.error)
      setOpening(null)
    })
  }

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
        <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
          <PiArrowsClockwise size={14} aria-hidden="true" />
          {lastRunAt ? t('page.updated', { time: relative(lastRunAt, now, locale) }) : t('page.updatedNever')}
        </p>
      </header>

      <div role="tablist" aria-label={t('page.title')} className="flex gap-1 border-b border-hairline">
        {TABS.map((item) => (
          <button key={item} type="button" role="tab" id={`boost-tab-${item}`} aria-selected={tab === item} aria-controls="boost-panel"
            onClick={() => setTab(item)}
            className={`-mb-px min-h-11 border-b-2 px-3 text-sm font-semibold transition-colors ${
              tab === item ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}>
            {t(`tabs.${item}`)}
            {item === 'saved' && saved.length > 0 && <span className="ml-1.5 text-xs font-medium text-ink-muted tabular-nums">{saved.length}</span>}
          </button>
        ))}
      </div>

      {failure && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{failure}</p>}

      <div id="boost-panel" role="tabpanel" aria-labelledby={`boost-tab-${tab}`} className="space-y-6">
      {tab === 'moments' && (moments.length > 0
        ? <Moments moments={moments} now={now} opening={opening} onOpen={open} />
        : <p className="rounded-xl border border-dashed border-hairline bg-white px-4 py-8 text-center text-sm text-ink-muted">{t('empty.moments')}</p>)}

      {tab === 'saved' && <Saved saved={saved} />}

      {tab === 'trends' && <>
      {failed && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{t('page.loadFailed')}</p>}

      {ideas.length > 0 && (
        <div className="space-y-3">
          <div role="group" aria-label={t('filters.categories')} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            <Chip active={category === null} onClick={() => setCategory(null)}>{t('filters.all')}</Chip>
            {/* Every category, also on the free plan: an empty one says so (and why, for a free account). */}
            {TREND_CATEGORIES.map((item) => (
              <Chip key={item} active={category === item} onClick={() => setCategory(item)}>
                <span aria-hidden="true">{TREND_CATEGORY_EMOJI[item]}</span> {t(`filters.category.${item}`)}
              </Chip>
            ))}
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

      {shown.length > 0 ? (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((idea) => (
            <li key={idea.id} className="min-w-0">
              <IdeaCard idea={idea} now={now} locale={locale} opening={opening === idea.id} disabled={opening !== null}
                onMake={() => open(idea.id, () => startTrendCarouselAction(idea.id))} />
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

      <p className="text-xs text-ink-muted">{t('note')}</p>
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
            <PiArrowRight size={14} aria-hidden="true" className="shrink-0 text-ink-muted" />
          </Link>
        </li>
      ))}
    </ul>
  )
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-full border px-3.5 text-sm font-medium transition-colors ${
        active ? 'border-ink bg-ink text-white' : 'border-hairline bg-white text-ink hover:border-ink/40'}`}>
      {children}
    </button>
  )
}

function Moments({ moments, now, opening, onOpen }: {
  moments: SalesMoment[]; now: number; opening: string | null; onOpen: (key: string, start: () => Promise<StartResult>) => void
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
        </div>
      )}
    </section>
  )
}

function IdeaCard({ idea, now, locale, opening, disabled, onMake }: {
  idea: TrendIdea; now: number; locale: string; opening: boolean; disabled: boolean; onMake: () => void
}) {
  const t = useTranslations('ideas')
  // An outlet's thumbnail can be gone or refused; the card then shows the icon, as for a story without one.
  const [broken, setBroken] = useState(false)
  const score = t('card.score', { score: idea.score })
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-hairline bg-white transition hover:border-accent/50 hover:shadow-sm">
      <div className="relative aspect-[16/9] bg-zinc-100">
        {idea.imageUrl && !broken ? (
          // The outlet's own thumbnail from its server, as its feed offers it: next/image would proxy and store it.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={idea.imageUrl} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer"
            onError={() => setBroken(true)} className="size-full object-cover object-[50%_30%]" />
        ) : (
          <span className="flex size-full items-center justify-center text-accent/70">
            <PiLightbulb size={34} aria-hidden="true" />
          </span>
        )}
        <span title={score} aria-label={score}
          className="absolute top-2 right-2 rounded-full bg-white/95 px-2 py-0.5 text-xs font-semibold tabular-nums text-accent-deep shadow-sm">{idea.score}</span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs text-ink-muted">
            <span aria-hidden="true">{TREND_CATEGORY_EMOJI[idea.category]}</span> {t(`filters.category.${idea.category}`)}
            {' · '}{relative(idea.publishedAt, now, locale)}
          </p>
          {idea.made && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
              <PiCheckCircle size={13} aria-hidden="true" />{t('card.made')}
            </span>
          )}
        </div>
        <h3 className="mt-2 text-base leading-snug font-semibold text-ink">
          {/* The whole card opens Buat: this button's ::after lies over it, under the two controls below. */}
          <button type="button" onClick={onMake} disabled={disabled}
            className="text-left group-hover:text-accent-deep after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-accent">
            {idea.title}
          </button>
        </h3>
        {idea.summary && <p className="mt-1 line-clamp-3 text-sm text-ink-muted">{idea.summary}</p>}
        <p className="mt-3 rounded-lg bg-accent-soft/50 px-3 py-2 text-sm text-ink">
          <PiLightbulb size={14} aria-hidden="true" className="mr-1 inline align-[-2px] text-accent" />
          <span className="font-semibold text-accent-deep">{t('card.idea')}</span> {idea.angle}
        </p>
        <div className="relative z-10 mt-auto flex items-center gap-2 pt-4">
          <button type="button" onClick={onMake} disabled={disabled}
            className="inline-flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold whitespace-nowrap text-white hover:bg-accent-deep disabled:opacity-60">
            {opening ? <PiArrowsClockwise size={16} aria-hidden="true" className="animate-spin" /> : <PiSparkle size={16} aria-hidden="true" />}
            {opening ? t('card.making') : t('card.make')}
          </button>
          <a href={idea.url} target="_blank" rel="noopener noreferrer nofollow" title={t('card.source', { source: idea.source })}
            className="inline-flex h-9 max-w-[45%] items-center gap-1 rounded-lg border border-hairline px-2.5 text-sm text-ink-muted hover:text-ink">
            <span className="truncate">{idea.source}</span><PiArrowSquareOut size={14} aria-hidden="true" className="shrink-0" />
          </a>
        </div>
      </div>
    </article>
  )
}
