'use client'

import { useTranslations, useLocale } from 'next-intl'

import type { Locale } from '@/i18n/locale-config'
import { confirmDialog } from '@/components/confirm-dialog'
import {
  BadgeCheck,
  BarChart3,
  Check,
  ChevronDown,
  CircleAlert,
  CircleDashed,
  Copy,
  ArrowRight,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Lightbulb,
  LoaderCircle,
  Search,
  Trash2,
  Users,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { LinkIcon } from '@/components/link-icon'
import { ExternalImage } from '@/components/media-image'
import { formatCount, formatRate } from '@/lib/analytics-metrics'
import { BUCKET_HOURS } from '@/lib/analytics-insights'
import { dateFormat, parseWibInput } from '@/lib/format'
import { weekdayShort } from '@/lib/schedule-slots'
import { analyzeRequest, type ChatPart, type CompetitorView, type ScriptItem } from '@/lib/chat-options'
import { BULLET, slideIssue, type ScriptSlide } from '@/lib/script-check'
import { discardScriptAction, saveIdeasAction } from './actions'
import { Bullets, ErrorText, GHOST, NUMBER, PRIMARY, SECONDARY, ToolResult, type CardContext } from './card-frame'
import { ToolConfirmCard } from './confirm-card'

const LoadingCard = () => <div className="h-40 animate-pulse rounded-2xl border border-hairline bg-zinc-50 motion-reduce:animate-none" aria-hidden="true" />
// The two heaviest cards (the Acuan panel with its fonts, the schedule) download only in a chat that has one.
const BulkCard = dynamic(() => import('./bulk-cards').then((module) => module.BulkCard), { loading: LoadingCard })
const ScheduleCard = dynamic(() => import('./schedule-card').then((module) => module.ScheduleCard), { loading: LoadingCard })

export const formatBytes = (size: number, locale: Locale = 'id') =>
  size >= 1024 * 1024 ? `${(size / (1024 * 1024)).toFixed(1).replace('.', locale === 'id' ? ',' : '.')} MB` : `${Math.max(1, Math.round(size / 1024))} KB`

/** A file the owner sent. A PDF's text was read once and not kept, so only its name stays. */
export function AttachmentBubble({ kind, name, size }: { kind: 'image' | 'pdf'; name: string; size: number }) {
  const locale = useLocale()
  const Icon = kind === 'pdf' ? FileText : ImageIcon
  return (
    <span className="inline-flex max-w-full items-center gap-2 rounded-xl border border-hairline bg-paper px-3 py-2 text-xs text-ink">
      <Icon size={16} strokeWidth={1.75} className={kind === 'pdf' ? 'shrink-0 text-red-600' : 'shrink-0 text-accent'} aria-hidden="true" />
      <span className="min-w-0 truncate font-medium">{name}</span>
      <span className="shrink-0 text-ink-muted">{formatBytes(size, locale)}</span>
    </span>
  )
}

/** Everything a message shows beside its text, in the order the tools ran. `folded`: the answer has its own result card and this only backs it. */
export function PartView({ part, context, folded = false }: { part: ChatPart; context: CardContext; folded?: boolean }) {
  const t = useTranslations('mimo.cards')
  switch (part.type) {
    case 'attachment':
      return null
    case 'sources':
      return <SourcesCard query={part.query} results={part.results} folded={folded} />
    case 'competitors':
      return <CompetitorList query={part.query} competitors={part.competitors} context={context} />
    case 'analysis':
      return <AnalysisCard part={part} />
    case 'scripts':
      return <ScriptBatch items={part.items} errors={part.errors} context={context} />
    case 'ideas':
      return <IdeasCard part={part} context={context} />
    case 'copy':
      return <CopyCard part={part} />
    case 'content_status':
      return <ContentStatusCard query={part.query} items={part.items} context={context} />
    case 'bulk':
      return <BulkCard part={part} context={context} />
    case 'analytics':
      return <AnalyticsCard part={part} folded={folded} />
    case 'schedule':
      return <ScheduleCard sessionId={context.sessionId} messageId={context.messageId} cardId={part.id} />
    case 'confirm':
      return <ToolConfirmCard part={part} context={context} />
    case 'tool_error':
      return (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          {part.message}
        </p>
      )
    case 'failed':
      return (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <CircleAlert size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          {t('replyFailed', { message: part.message })}
        </p>
      )
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** Answers from before the links were resolved still hold Google's redirect: its host says nothing about the page. */
const sourceHost = ({ title, url }: { title: string; url: string }) => {
  const host = hostOf(url)
  return host === title || host === 'vertexaisearch.cloud.google.com' ? null : host
}

function SourcesCard({ query, results, folded }: { query: string; results: { title: string; url: string }[]; folded: boolean }) {
  const t = useTranslations('mimo.cards')
  return (
    <ToolResult icon={Globe} label={t('webResults', { query })} folded={folded}>
      {results.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('noResults')}</p>
      ) : (
        <ol className="space-y-1.5">
          {results.map((result) => (
            <li key={result.url}>
              <a
                href={result.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="group flex items-baseline gap-2 text-sm text-ink hover:text-accent"
              >
                <span className="min-w-0 truncate group-hover:underline">{result.title || hostOf(result.url)}</span>
                <span className="shrink-0 text-xs text-ink-muted">{sourceHost(result)}</span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </ToolResult>
  )
}

function CompetitorList({ query, competitors, context }: { query: string; competitors: CompetitorView[]; context: CardContext }) {
  const t = useTranslations('mimo.cards')
  const locale = useLocale()
  const [picked, setPicked] = useState<string[]>([])
  const ask = context.ask
  const toggle = (username: string) =>
    setPicked((current) => (current.includes(username) ? current.filter((name) => name !== username) : [...current, username]))

  return (
    <ToolResult icon={Users} label={t('intelResults', { query })}>
      {competitors.length === 0 ? (
        <p className="text-sm text-ink-muted">{t('noAccounts')}</p>
      ) : (
        <>
          <ul className="divide-y divide-hairline">
            {competitors.map((account) => (
              <CompetitorCard
                key={account.username}
                account={account}
                checked={picked.includes(account.username)}
                onToggle={() => toggle(account.username)}
                onAnalyze={ask ? () => ask(analyzeRequest([account.username], locale)) : null}
              />
            ))}
          </ul>
          {competitors.length > 1 && (
            <div className="mt-3 flex items-center justify-end gap-2 border-t border-hairline pt-3">
              <span className="text-xs text-ink-muted">{t('selected', { count: picked.length })}</span>
              <button
                type="button"
                disabled={!ask || picked.length === 0}
                onClick={() => ask?.(analyzeRequest(picked, locale))}
                className={PRIMARY}
              >
                {t('analyzeSelected')}
              </button>
            </div>
          )}
        </>
      )}
    </ToolResult>
  )
}

function CompetitorCard({
  account,
  checked,
  onToggle,
  onAnalyze,
}: {
  account: CompetitorView
  checked: boolean
  onToggle: () => void
  onAnalyze: (() => void) | null
}) {
  const t = useTranslations('mimo.cards')
  const locale = useLocale()
  const latest = account.recentPosts[0]
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        aria-label={t('selectAccount', { username: account.username })}
        className="mt-3 size-4 shrink-0 accent-[var(--color-accent)]"
      />
      {account.avatar ? (
        <ExternalImage src={account.avatar} className="size-10 shrink-0 rounded-full bg-zinc-100 object-cover" />
      ) : (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-sm font-semibold text-ink-muted uppercase">
          {account.username.slice(0, 1)}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <a
            href={`https://www.instagram.com/${account.username}/`}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex items-center gap-1 text-sm font-semibold text-ink hover:underline"
          >
            @{account.username}
            {account.verified && <BadgeCheck size={14} className="text-sky-500" aria-label={t('verified')} />}
          </a>
          <span className="text-xs text-ink-muted">
            {t('accountStats', { followers: formatCount(account.followers, locale), posts: formatCount(account.postsCount, locale) })}
          </span>
        </div>
        {account.name && <p className="text-xs text-ink-muted">{account.name}</p>}
        {account.bio && <p className="mt-1 line-clamp-2 text-sm whitespace-pre-line text-ink">{account.bio}</p>}
        {latest && (
          <p className="mt-1 line-clamp-1 text-xs text-ink-muted">
            {t('latestPost', { caption: latest.caption || t('noCaption'), likes: formatCount(latest.likes, locale) })}
          </p>
        )}
      </div>
      {onAnalyze && (
        <button type="button" onClick={onAnalyze} className={`${GHOST} shrink-0 text-accent`}>
          {t('analyzePattern')}
        </button>
      )}
    </li>
  )
}

const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}.00`

/** read_analytics: the account's own numbers, so the owner sees what Mimo bases its advice on. */
function AnalyticsCard({ part, folded }: { part: Extract<ChatPart, { type: 'analytics' }>; folded: boolean }) {
  const t = useTranslations('mimo.cards')
  const locale = useLocale()
  const days = weekdayShort(locale)
  const stats = [
    { label: t('statPosts'), value: formatCount(part.summary.postCount, locale) },
    { label: t('statViews'), value: formatCount(part.summary.views, locale) },
    { label: t('statInteractions'), value: formatCount(part.summary.interactions, locale) },
    { label: t('statEngagement'), value: formatRate(part.summary.engagementRate, locale) },
  ]
  const times = [...part.bestDays, ...part.bestHours.filter((slot) => !part.bestDays.some((day) => day.hour === slot.hour))].slice(0, 4)
  return (
    <ToolResult icon={BarChart3} label={t('analyticsTitle', { days: part.days })} folded={folded}>
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stats.map((stat) => (
            <div key={stat.label} className="rounded-xl bg-zinc-50 px-3 py-2">
              <dt className="text-[11px] font-medium text-ink-muted">{stat.label}</dt>
              <dd className="mt-0.5 text-base font-semibold tabular-nums text-ink">{stat.value}</dd>
            </div>
          ))}
        </dl>
        {part.top.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-ink-muted">{t('topPosts')}</h4>
            <ol className="mt-1.5 divide-y divide-hairline">
              {part.top.map((post, index) => (
                <li key={post.mediaId} className="flex items-start gap-3 py-2">
                  <span className="mt-0.5 w-4 shrink-0 text-xs font-semibold tabular-nums text-ink-soft">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm text-ink">{post.caption || t('noCaption')}</p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {t('postMeta', { format: post.format, date: post.postedAt.slice(0, 10), interactions: formatCount(post.interactions, locale), rate: formatRate(post.engagementRate, locale) })}
                    </p>
                  </div>
                  {post.permalink && (
                    <a href={post.permalink} target="_blank" rel="noopener noreferrer nofollow" aria-label={t('openPost')}
                      className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
        {times.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-ink-muted">{t('bestTimes')}</h4>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {times.map((slot) => (
                <li key={`${slot.weekday}-${slot.hour}`} className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent">
                  {slot.weekday ? `${days[slot.weekday - 1]} ` : ''}{hourLabel(slot.hour)}–{hourLabel((slot.hour + BUCKET_HOURS) % 24)}
                  <span className="font-normal text-ink-muted"> · {t('slotAverage', { count: formatCount(slot.avgInteractions, locale), posts: slot.posts })}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {part.formats.length > 1 && (
          <p className="text-xs text-ink-muted">
            {part.formats.map((format) => t('formatLine', { format: format.format, posts: format.posts, count: formatCount(format.avgInteractions, locale) })).join(' · ')}
          </p>
        )}
      </div>
    </ToolResult>
  )
}

function AnalysisCard({ part }: { part: Extract<ChatPart, { type: 'analysis' }> }) {
  const t = useTranslations('mimo.cards')
  const label = part.competitors.length > 0 ? t('analysisOf', { accounts: part.competitors.map((name) => `@${name}`).join(', ') }) : t('analysis')
  return (
    <ToolResult icon={Search} label={label}>
      <div className="space-y-3">
        {part.hooks.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-ink-muted">{t('hooks')}</h4>
            <Bullets items={part.hooks} />
          </div>
        )}
        {part.frequency && (
          <div>
            <h4 className="text-xs font-semibold text-ink-muted">{t('frequency')}</h4>
            <p className="mt-1 text-sm text-ink">{part.frequency}</p>
          </div>
        )}
        {part.pillars.length > 0 && (
          <div>
            <h4 className="text-xs font-semibold text-ink-muted">{t('pillars')}</h4>
            <Bullets items={part.pillars} />
          </div>
        )}
      </div>
    </ToolResult>
  )
}

/** A slide's body as written: points get the accent marker, like the script in Buat. */
function SlideBody({ body }: { body: string }) {
  return (
    <p className="text-sm whitespace-pre-line text-ink">
      {body.split('\n').map((line, index) => {
        const bullet = BULLET.exec(line)
        return (
          <span key={index} className="block">
            {bullet ? (
              <>
                <span className="text-accent">{bullet[1]}</span>
                {bullet[2]}
              </>
            ) : (
              line || '\u00a0'
            )}
          </span>
        )
      })}
    </p>
  )
}

/** One slide: its heading in the outline, all of its text when open or when the owner has to fix it. */
function SlideRow({ slide, number, open }: { slide: ScriptSlide; number: number; open: boolean }) {
  const t = useTranslations('mimo.cards')
  const problems = useTranslations('editor.scriptOptions')
  const locale = useLocale()
  const issue = slideIssue(slide, number, false, locale)
  const problem = issue && problems(issue.key, issue.values)
  return (
    <li className="flex gap-3">
      <span
        className={`mt-0.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${problem ? 'bg-red-100 text-red-700' : 'bg-accent-soft text-accent'}`}
      >
        {number}
      </span>
      <div className="min-w-0 flex-1">
        {slide.label && <p className={`text-[11px] font-medium uppercase ${problem ? 'text-red-700' : 'text-ink-muted'}`}>{slide.label}</p>}
        {slide.title && <p className="text-sm font-semibold text-ink">{slide.title}</p>}
        {slide.body && (open || problem || !slide.title) && <SlideBody body={slide.body} />}
        {problem && <p className="mt-0.5 text-xs text-red-700">{t('fixProblem', { problem })}</p>}
      </div>
    </li>
  )
}

function ScriptBatch({ items, errors, context }: { items: ScriptItem[]; errors: string[]; context: CardContext }) {
  const t = useTranslations('mimo.cards')
  return (
    <div className="space-y-3">
      {items.map((item) => (
        <ScriptPreviewCard key={item.ideaId} item={item} context={context} outline={items.length > 1} />
      ))}
      {errors.length > 0 && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <p className="font-medium">{t('scriptsFailed')}</p>
          <Bullets items={errors} />
        </div>
      )}
    </div>
  )
}

/** A script to judge: a single one opens in full, several start as outlines so they can be compared. */
function ScriptPreviewCard({ item, context, outline }: { item: ScriptItem; context: CardContext; outline: boolean }) {
  const t = useTranslations('mimo.cards')
  const [open, setOpen] = useState(!outline)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const { sessionId, messageId } = context

  if (item.state === 'discarded') {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-dashed border-hairline px-4 py-3 text-sm text-ink-muted">
        <Trash2 size={14} aria-hidden="true" />
        {t('discarded', { title: item.title })}
      </p>
    )
  }

  return (
    <ToolResult icon={FileText} label={t('scriptSlides', { count: item.script.length })}>
      <h4 className="text-[15px] leading-snug font-semibold text-ink">{item.title}</h4>
      <ol className={`mt-3 ${open ? 'space-y-3' : 'space-y-2'}`}>
        {item.script.map((slide, index) => (
          <SlideRow key={index} slide={slide} number={index + 1} open={open} />
        ))}
      </ol>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`${GHOST} mt-2 -ml-3`}>
        <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        {t(open ? 'onlyOutline' : 'fullScript')}
      </button>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
        <Link href={`/buat?ide=${item.ideaId}`} className={PRIMARY}>
          <LinkIcon size={14}><Check size={14} aria-hidden="true" /></LinkIcon>
          {t('approve')}
        </Link>
        <button
          type="button"
          disabled={pending || !sessionId}
          onClick={async () => {
            if (!sessionId || !(await confirmDialog({
              title: t('discardConfirm', { title: item.title }),
              description: t('discardDescription'),
              confirmLabel: t('discard'),
              tone: 'danger',
            }))) return
            startTransition(async () => {
              setError(await discardScriptAction(sessionId, messageId, item.ideaId).catch(() => t('failed')))
            })
          }}
          className={GHOST}
        >
          {pending ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
          {t('discard')}
        </button>
        <span className="text-xs text-ink-muted">{t('savedIdeaHint')}</span>
      </div>
      {error && (
        <div className="mt-2">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
    </ToolResult>
  )
}

const IDEA_TIME: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }

/** suggest_ideas: pick some to keep in Buat or to have made, or open one there right away. */
function IdeasCard({ part, context }: { part: Extract<ChatPart, { type: 'ideas' }>; context: CardContext }) {
  const t = useTranslations('mimo.cards')
  const locale = useLocale()
  const router = useRouter()
  const [picked, setPicked] = useState<string[]>([])
  const [saved, setSaved] = useState<string[]>([])
  const [opening, setOpening] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const { ask, sessionId, messageId } = context
  const allSaved = picked.length > 0 && picked.every((key) => saved.includes(key))

  const save = (keys: string[], then?: () => void) =>
    startTransition(async () => {
      setError(null)
      const failed = sessionId ? await saveIdeasAction(sessionId, messageId, keys).catch(() => t('failed')) : t('failed')
      if (failed) {
        setOpening(null)
        return setError(failed)
      }
      setSaved((current) => [...new Set([...current, ...keys])])
      then?.()
    })

  return (
    <ToolResult icon={Lightbulb} label={`${part.title} · ${part.items.length}`}>
      <p className="pb-3 text-sm text-ink-muted">{t('ideasNotYet')}</p>
      <ol className="divide-y divide-hairline">
        {part.items.map((item, index) => {
          const at = item.when ? parseWibInput(item.when) : null
          return (
            <li key={item.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 sm:flex-nowrap">
              <input
                type="checkbox"
                checked={picked.includes(item.key)}
                onChange={() => setPicked((current) => (current.includes(item.key) ? current.filter((key) => key !== item.key) : [...current, item.key]))}
                aria-label={t('ideaNumber', { number: index + 1, title: item.title })}
                className="mt-0.5 size-4 shrink-0 self-start accent-[var(--color-accent)]"
              />
              <span className={`${NUMBER} self-start`} aria-hidden="true">{index + 1}</span>
              <div className="min-w-0 flex-1 basis-1/2">
                {at && <p className="text-xs font-medium text-accent">{dateFormat(locale, IDEA_TIME).format(at)} WIB</p>}
                <p className="text-sm font-semibold text-ink">{item.title}</p>
                {item.angle && <p className="mt-0.5 text-sm text-ink-muted">{item.angle}</p>}
                {item.pillar && <span className="mt-1.5 inline-block rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-ink-muted">{item.pillar}</span>}
              </div>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  setOpening(item.key)
                  // The conversation goes along, so Buat can lead back to this list.
                  save([item.key], () => router.push(`/buat?ide=${item.key}${sessionId ? `&dari=${sessionId}` : ''}`))
                }}
                className="inline-flex min-h-11 w-full shrink-0 items-center justify-center gap-1.5 rounded-full border border-accent/40 bg-white px-4 text-sm font-semibold text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 sm:w-auto"
              >
                {t('makeIdea')}
                <span className="sr-only">: {item.title}</span>
                {opening === item.key
                  ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                  : <ArrowRight size={14} aria-hidden="true" />}
              </button>
            </li>
          )
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
        <button type="button" onClick={() => setPicked(picked.length === part.items.length ? [] : part.items.map((item) => item.key))} className={GHOST}>
          {t(picked.length === part.items.length ? 'pickNone' : 'pickAll')}
        </button>
        <span className="mr-auto text-xs text-ink-muted" role="status">{picked.length > 0 && t('ideasPicked', { count: picked.length })}</span>
        <button type="button" disabled={pending || picked.length === 0 || allSaved} onClick={() => save(picked)} className={SECONDARY}>
          {allSaved && <Check size={14} aria-hidden="true" />}
          {t(allSaved ? 'ideasSaved' : 'saveIdeas')}
        </button>
        <button
          type="button"
          disabled={!ask || picked.length === 0}
          onClick={() => ask?.(t('makeIdeasRequest', { titles: part.items.filter((item) => picked.includes(item.key)).map((item) => item.title).join('\n') }))}
          className={PRIMARY}
        >
          {t('makeIdeas', { count: picked.length })}
        </button>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
    </ToolResult>
  )
}

/** write_copy: texts to paste elsewhere, one copy button each. */
function CopyCard({ part }: { part: Extract<ChatPart, { type: 'copy' }> }) {
  return (
    <ToolResult icon={FileText} label={part.title}>
      <ol className="divide-y divide-hairline">
        {part.items.map((item, index) => <CopyRow key={index} item={item} number={index + 1} />)}
      </ol>
    </ToolResult>
  )
}

function CopyRow({ item, number }: { item: Extract<ChatPart, { type: 'copy' }>['items'][number]; number: number }) {
  const t = useTranslations('mimo.cards')
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    try {
      await navigator.clipboard.writeText(item.text)
      setState('copied')
      setTimeout(() => setState('idle'), 2000)
    } catch {
      setState('failed')
    }
  }
  return (
    <li className="py-3 first:pt-0 last:pb-0">
      <div className="mb-1.5 flex items-center gap-2">
        <span className={NUMBER} aria-hidden="true">{number}</span>
        <p className="min-w-0 flex-1 text-xs font-medium text-ink-muted">{item.label}</p>
        <button type="button" onClick={copy} aria-label={t('copyLabel', { number })} className={`${SECONDARY} shrink-0`}>
          {state === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span role="status">{t(state === 'copied' ? 'copied' : 'copy')}</span>
        </button>
      </div>
      <p className="text-sm leading-relaxed break-words whitespace-pre-wrap text-ink">{item.text}</p>
      {state === 'failed' && <ErrorText>{t('copyFailed')}</ErrorText>}
    </li>
  )
}

function ContentStatusCard({
  query,
  items,
  context,
}: {
  query: string
  items: Extract<ChatPart, { type: 'content_status' }>['items']
  context: CardContext
}) {
  const t = useTranslations('mimo.cards')
  const ask = context.ask
  return (
    <ToolResult icon={Search} label={query ? t('contentCheck', { query }) : t('contentList')}>
      {items.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 text-sm text-ink">
            <CircleDashed size={16} className="text-ink-soft" aria-hidden="true" />
            {t(query ? 'notCreated' : 'noContent')}
          </p>
          {ask && query && (
            <button type="button" onClick={() => ask(t('writeRequest', { query }))} className={SECONDARY}>
              {t('createNow')}
            </button>
          )}
        </div>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => (
            <li key={`${item.kind}-${item.id}`} className="flex items-center gap-3">
              <Check size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-sm font-medium text-ink">{item.title}</span>
                <span className="block text-xs text-ink-muted">{item.status}</span>
              </span>
              <Link
                href={item.kind === 'post' ? `/buat?id=${item.id}` : `/buat?ide=${item.id}`}
                className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline"
              >
                {t('openCreate')}
                <LinkIcon size={12}><ExternalLink size={12} aria-hidden="true" /></LinkIcon>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </ToolResult>
  )
}
