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
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  Lightbulb,
  LoaderCircle,
  RotateCw,
  Search,
  Trash2,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition, type ReactNode } from 'react'
import { LinkIcon } from '@/components/link-icon'
import { ExternalImage } from '@/components/media-image'
import { isStorageFull, STORAGE_CLEANUP_HREF, useStorageFull } from '@/components/storage-full'
import { formatCount, formatRate } from '@/lib/analytics-metrics'
import { BUCKET_HOURS } from '@/lib/analytics-insights'
import { dateFormat, parseWibInput } from '@/lib/format'
import { weekdayShort } from '@/lib/schedule-slots'
import {
  analyzeRequest,
  BULK_ANGLE_MAX_LENGTH,
  BULK_TITLE_MAX_LENGTH,
  bulkItemCost,
  type BulkEdit,
  type BulkItem,
  type BulkPlanItem,
  type BulkStage,
  type BulkStatus,
  type BulkSettings,
  type ChatPart,
  type CompetitorView,
  type ScriptItem,
} from '@/lib/chat-options'
import { formatCreditShare } from '@/lib/billing-options'
import { AUTO_PRODUCT, AUTO_REFERENCE, type ProductOption, type ReferenceOption } from '@/lib/content-options'
import { ReferencePicker, useAcuan } from '../buat/reference-picker'
import { TASK_CREDITS } from '@/lib/billing-options'
import { DENSITY_ORDER, isTextDensity, type TextDensity } from '@/lib/density-options'
import { BULLET, slideProblem, type ScriptSlide } from '@/lib/script-options'
import { retryContentJobAction } from '../buat/content-actions'
import { cancelBulkAction, discardScriptAction, resolveConfirmAction, saveIdeasAction, startBulkAction } from './actions'
import { useBulkStatus } from './use-bulk-status'
import { ScheduleCard } from './schedule-card'


const SMALL_BUTTON =
  'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-60'
const PRIMARY = `${SMALL_BUTTON} bg-accent text-white hover:bg-accent-deep`
const SECONDARY = `${SMALL_BUTTON} border border-hairline bg-paper text-ink hover:bg-zinc-50`
const GHOST = `${SMALL_BUTTON} text-ink-muted hover:bg-zinc-100 hover:text-ink`

/** Where a card's buttons act, and how they ask Mimo something next. */
export interface CardContext {
  sessionId: string | null
  messageId: string
  /** Sends a message to Mimo, e.g. from Analisis yang dipilih. Null while an answer is on its way. */
  ask: ((text: string) => void) | null
  products: Pick<ProductOption, 'id' | 'label' | 'imageCount'>[]
  defaultDensity: TextDensity
  /** Brand › Referensi groups the bulk card can pin as the design. */
  references: ReferenceOption[]
}

export const formatBytes = (size: number, locale: Locale = 'id') =>
  size >= 1024 * 1024 ? `${(size / (1024 * 1024)).toFixed(1).replace('.', locale === 'id' ? ',' : '.')} MB` : `${Math.max(1, Math.round(size / 1024))} KB`

/** One thin frame for every tool's result: an icon, a label, then what the tool found. */
function ToolResult({ icon: Icon, label, children }: { icon: LucideIcon; label: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-hairline bg-paper">
      <h3 className="flex items-center gap-2 border-b border-hairline px-4 py-2.5 text-xs font-medium text-ink-muted">
        <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0 truncate">{label}</span>
      </h3>
      <div className="px-4 py-3">{children}</div>
    </section>
  )
}

const ErrorText = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="text-xs text-red-700">
    {children}
  </p>
)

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

/** Everything a message shows beside its text, in the order the tools ran. */
export function PartView({ part, context }: { part: ChatPart; context: CardContext }) {
  const t = useTranslations('mimo.cards')
  switch (part.type) {
    case 'attachment':
      return null
    case 'sources':
      return <SourcesCard query={part.query} results={part.results} />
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
      return <AnalyticsCard part={part} />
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

function SourcesCard({ query, results }: { query: string; results: { title: string; url: string }[] }) {
  const t = useTranslations('mimo.cards')
  return (
    <ToolResult icon={Globe} label={t('webResults', { query })}>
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
                <span className="shrink-0 text-xs text-ink-soft">{hostOf(result.url)}</span>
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

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="mt-1 space-y-0.5 text-sm text-ink">
      {items.map((item) => (
        <li key={item} className="flex gap-2">
          <span className="text-accent" aria-hidden="true">
            •
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}

const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}.00`

/** read_analytics: the account's own numbers, so the owner sees what Mimo bases its advice on. */
function AnalyticsCard({ part }: { part: Extract<ChatPart, { type: 'analytics' }> }) {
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
    <ToolResult icon={BarChart3} label={t('analyticsTitle', { days: part.days })}>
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

function SlideRow({ slide, number }: { slide: ScriptSlide; number: number }) {
  const t = useTranslations('mimo.cards')
  const locale = useLocale()
  const problem = slideProblem(slide, number, false, locale)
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
        {slide.body && <SlideBody body={slide.body} />}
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
        <ScriptPreviewCard key={item.ideaId} item={item} context={context} />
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

function ScriptPreviewCard({ item, context }: { item: ScriptItem; context: CardContext }) {
  const t = useTranslations('mimo.cards')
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
      <ol className="mt-3 space-y-3">
        {item.script.map((slide, index) => (
          <SlideRow key={index} slide={slide} number={index + 1} />
        ))}
      </ol>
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

const NUMBER = 'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent'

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
      <ol className="divide-y divide-hairline">
        {part.items.map((item, index) => {
          const at = item.when ? parseWibInput(item.when) : null
          return (
            <li key={item.key} className="flex gap-3 py-3 first:pt-0">
              <input
                type="checkbox"
                checked={picked.includes(item.key)}
                onChange={() => setPicked((current) => (current.includes(item.key) ? current.filter((key) => key !== item.key) : [...current, item.key]))}
                aria-label={t('ideaNumber', { number: index + 1, title: item.title })}
                className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
              />
              <span className={NUMBER} aria-hidden="true">{index + 1}</span>
              <div className="min-w-0 flex-1">
                {at && <p className="text-xs font-medium text-accent">{dateFormat(locale, IDEA_TIME).format(at)} WIB</p>}
                <p className="text-sm font-semibold text-ink">{item.title}</p>
                {item.angle && <p className="mt-0.5 text-sm text-ink-muted">{item.angle}</p>}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                  {item.pillar && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-ink-muted">{item.pillar}</span>}
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      setOpening(item.key)
                      save([item.key], () => router.push(`/buat?ide=${item.key}`))
                    }}
                    className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-60"
                  >
                    {t('makeIdea')}
                    {opening === item.key
                      ? <LoaderCircle size={12} className="animate-spin" aria-hidden="true" />
                      : <ExternalLink size={12} aria-hidden="true" />}
                  </button>
                </div>
              </div>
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

const BULK_STAGES: Record<BulkStage, { tone: string; spin?: boolean }> = {
  writing: { tone: 'text-ink-muted', spin: true },
  review: { tone: 'text-accent' },
  drafting: { tone: 'text-ink-muted', spin: true },
  rendering: { tone: 'text-ink-muted', spin: true },
  done: { tone: 'text-emerald-700' },
  failed: { tone: 'text-red-700' },
  cancelled: { tone: 'text-ink-soft' },
  gone: { tone: 'text-ink-soft' },
}

const LINK = 'inline-flex shrink-0 items-center gap-1 text-xs font-medium text-accent hover:underline'
const FIELD =
  'block w-full rounded-lg border border-hairline bg-paper px-2.5 py-1.5 text-sm text-ink placeholder:text-ink-soft focus:border-accent/60 focus:outline-none'

/** A cost as owners see it: a share of the plan's quota, never raw credits. Null without a plan to compare to. */
const quotaShare = (cost: number, planCredits: number | undefined, locale: Locale, t: ReturnType<typeof useTranslations<'mimo.cards'>>) =>
  planCredits && planCredits > 0 ? t('quotaShare', { share: formatCreditShare(cost, planCredits, locale) }) : null

/** Mimo's bulk card, by where it stands: a plan to edit, a start to finish, a cancelled plan, or posts on their way. */
function BulkCard({ part, context }: { part: Extract<ChatPart, { type: 'bulk' }>; context: CardContext }) {
  const t = useTranslations('mimo.cards')
  switch (part.state) {
    case 'proposed':
    case 'starting':
      return <BulkPlanCard part={part} context={context} />
    case 'cancelled':
      return (
        <p className="flex items-center gap-2 rounded-xl border border-dashed border-hairline px-4 py-3 text-sm text-ink-muted">
          <X size={14} aria-hidden="true" />
          {t('bulkCancelled')}
        </p>
      )
    case 'started':
      return <BulkContentCard items={part.items} errors={part.errors} cardId={part.id} context={context} />
  }
}

/**
 * The plan before anything is written or charged. The owner can rename new topics, change angles of what still
 * needs a script, and drop posts; Setuju starts them all. `starting` shows it read-only with a way to finish.
 */
function BulkPlanCard({ part, context }: { part: Extract<ChatPart, { type: 'bulk' }>; context: CardContext }) {
  const t = useTranslations('mimo.cards')
  const locale = useLocale()
  const { data } = useBulkStatus([])
  const [draft, setPlan] = useState(part.plan)
  const [draftSettings, setSettings] = useState<BulkSettings>(part.settings ?? {
    density: context.defaultDensity,
    productGroupId: AUTO_PRODUCT,
    referenceId: AUTO_REFERENCE,
  })
  // Once starting, the saved plan is what runs; local edits no longer apply.
  const plan = part.state === 'starting' ? part.plan : draft
  const settings = part.state === 'starting' ? part.settings ?? draftSettings : draftSettings
  const [pending, setPending] = useState<'start' | 'cancel' | null>(null)
  const [, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const storageFull = useStorageFull()
  const { sessionId, messageId } = context
  const starting = part.state === 'starting'
  const editable = !starting && pending === null
  const referenceValue = settings.referenceId === undefined ? AUTO_REFERENCE : settings.referenceId ?? ''
  // Loaded only while the plan can still change: a chat keeps many old cards.
  const acuan = useAcuan(referenceValue, (value) => setSettings((current) => ({ ...current, referenceId: value || null })), part.state === 'proposed')

  const totalShare = quotaShare(
    plan.reduce((sum, item) => sum + bulkItemCost(item, data?.rates), 0),
    data?.planCredits, locale, t,
  )
  const missingTitle = plan.some((item) => !item.ideaId && !item.title.trim())

  const update = (key: string, change: Partial<Pick<BulkPlanItem, 'title' | 'angle'>>) =>
    setPlan((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)))
  const remove = (key: string) => setPlan((current) => (current.length > 1 ? current.filter((item) => item.key !== key) : current))

  const run = (kind: 'start' | 'cancel') => {
    if (!sessionId || pending) return
    setPending(kind)
    setError(null)
    startTransition(async () => {
      const edits: BulkEdit[] = starting ? [] : plan.map(({ key, title, angle }) => ({ key, title, angle }))
      const result =
        kind === 'start'
          ? startBulkAction(sessionId, messageId, part.id, edits, settings)
          : cancelBulkAction(sessionId, messageId, part.id)
      const failure = await result.catch(() => t('failed'))
      setError(storageFull(failure) ? null : failure)
      setPending(null)
    })
  }

  return (
    <section className="rounded-2xl border border-accent/30 bg-paper">
      <h3 className="flex items-center gap-2 border-b border-hairline px-4 py-2.5 text-xs font-medium text-ink-muted">
        <Layers size={14} strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0 truncate">{t('bulkPlan', { count: plan.length })}</span>
      </h3>
      <div className="px-4 py-3">
        <div aria-live="polite">
          {starting ? (
            <p className="flex items-center gap-2 text-sm font-medium text-ink">
              <LoaderCircle size={14} className="animate-spin text-accent" aria-hidden="true" />
              {t('starting')}
            </p>
          ) : (
            <p className="text-xs text-ink-muted">
              {t('quotaHint')}
            </p>
          )}
        </div>

        <fieldset disabled={!editable} className="mt-4 min-w-0">
          <legend className="text-xs font-medium text-ink">{t('allSettings')}</legend>
          <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-xs text-ink-muted">
              {t('text')}
              <select
                value={settings.density}
                onChange={(event) => {
                  const density = event.target.value
                  if (isTextDensity(density)) setSettings((current) => ({ ...current, density }))
                }}
                className={`${FIELD} mt-1 min-h-9 disabled:opacity-60`}
              >
                {DENSITY_ORDER.map((key) => <option key={key} value={key}>{t(`density.${key}.label`)}</option>)}
              </select>
            </label>
            <div className="min-w-0 text-xs text-ink-muted">
              {t('design')}
              {/* Buat's Acuan panel in a dialog: the owner's references and Carousely's template packs. */}
              <div className="mt-1 flex min-h-9 items-center">
                <ReferencePicker acuan={acuan} value={referenceValue} onChange={(value) => setSettings((current) => ({ ...current, referenceId: value || null }))}
                  instagramUsername={null} labelCredits={TASK_CREDITS.reference_labels} />
              </div>
            </div>
          </div>
          <p className="mt-2 text-xs text-ink-muted">{t(`density.${settings.density}.description`)}</p>
          {plan.some((item) => item.scripted) && (
            <p className="mt-1 text-xs text-ink-muted">{t('savedScriptHint')}</p>
          )}
          {context.products.length === 0 && (
            <p className="mt-1 text-xs text-ink-muted">{t('noProducts')}</p>
          )}
        </fieldset>

        <ol className="mt-4 divide-y divide-hairline rounded-xl border border-hairline">
          {plan.map((item, index) => (
            <BulkPlanRow
              key={item.key}
              item={item}
              number={index + 1}
              editable={editable}
              removable={editable && plan.length > 1}
              onChange={(change) => update(item.key, change)}
              onRemove={() => remove(item.key)}
            />
          ))}
        </ol>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-t border-hairline px-4 py-3">
        <button
          type="button"
          disabled={pending !== null || !sessionId || (!starting && (missingTitle || plan.length === 0))}
          onClick={() => run('start')}
          className={PRIMARY}
        >
          {pending === 'start' ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
          {starting ? t('continue') : t('approveBulk', { count: plan.length })}
        </button>
        {!starting && (
          <button type="button" disabled={pending !== null || !sessionId} onClick={() => run('cancel')} className={GHOST}>
            {pending === 'cancel' && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />}
            {t('cancel')}
          </button>
        )}
        {totalShare && <span className="ml-auto text-xs text-ink-muted">{t('estimatedTotal', { share: totalShare })}</span>}
      </div>

      {(error || missingTitle || part.errors.length > 0) && (
        <div className="space-y-1 px-4 pb-3">
          {error && <ErrorText>{error}</ErrorText>}
          {missingTitle && !starting && <ErrorText>{t('emptyTitle')}</ErrorText>}
          {part.errors.map((line) => (
            <ErrorText key={line}>{line}</ErrorText>
          ))}
        </div>
      )}
    </section>
  )
}

function BulkPlanRow({
  item,
  number,
  editable,
  removable,
  onChange,
  onRemove,
}: {
  item: BulkPlanItem
  number: number
  editable: boolean
  removable: boolean
  onChange: (change: Partial<Pick<BulkPlanItem, 'title' | 'angle'>>) => void
  onRemove: () => void
}) {
  const t = useTranslations('mimo.cards')
  const [open, setOpen] = useState(false)
  const titleEditable = editable && !item.ideaId
  const angleEditable = editable && !item.scripted

  return (
    <li className="flex gap-3 px-3 py-3">
      <span className="mt-1.5 inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent">
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        {titleEditable ? (
          <input
            type="text"
            value={item.title}
            maxLength={BULK_TITLE_MAX_LENGTH}
            onChange={(event) => onChange({ title: event.target.value })}
            aria-label={t('titleNumber', { number })}
            placeholder={t('title')}
            className={`${FIELD} font-semibold`}
          />
        ) : (
          <p className="pt-1 text-sm font-semibold text-ink">
            {item.title}
            {item.ideaId && <span className="ml-2 text-[11px] font-medium text-ink-muted">{t('savedIdea')}</span>}
          </p>
        )}

        {item.scripted ? (
          <p className="flex items-center gap-1.5 text-xs text-ink-muted">
            <FileText size={12} aria-hidden="true" />
            {t('useSavedScript')}
          </p>
        ) : angleEditable ? (
          <input
            type="text"
            value={item.angle}
            maxLength={BULK_ANGLE_MAX_LENGTH}
            onChange={(event) => onChange({ angle: event.target.value })}
            aria-label={t('angleNumber', { number })}
            placeholder={t('anglePlaceholder')}
            className={`${FIELD} text-xs`}
          />
        ) : (
          item.angle && <p className="text-xs text-ink-muted">{item.angle}</p>
        )}

        <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
          <span>{t('slides', { count: item.slides })}</span>
          {item.points.length > 0 && (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
              className="inline-flex items-center gap-1 font-medium text-ink-muted hover:text-ink"
            >
              <ChevronDown size={12} className={`transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
              {open ? t('hideOutline') : t('showOutline')}
            </button>
          )}
        </div>
        {open && item.points.length > 0 && (
          <ol className="space-y-0.5 border-l-2 border-accent-soft pl-3 text-xs text-ink">
            {item.points.map((point, index) => (
              <li key={index} className="flex gap-2">
                <span className="shrink-0 text-ink-soft tabular-nums">{index + 1}.</span>
                <span>{point}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
      {editable && (
        <button
          type="button"
          disabled={!removable}
          onClick={onRemove}
          aria-label={t('removeTitle', { title: item.title || t('contentNumber', { number }) })}
          title={removable ? t('removePlan') : t('minimumOne')}
          className={`${GHOST} -mr-2 shrink-0 px-2`}
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </li>
  )
}

/** Posts a started plan made. The worker writes and draws each one; the stages come from polling. */
function BulkContentCard({ items, errors, cardId, context }: { items: BulkItem[]; errors: string[]; cardId: string; context: CardContext }) {
  const t = useTranslations('mimo.cards')
  const [scheduling, setScheduling] = useState(false)
  const { data, error: pollError, refresh } = useBulkStatus(items.map((item) => item.postId))

  const statusOf = (postId: string): BulkStatus | null =>
    data ? (data.items.find((status) => status.postId === postId) ?? { postId, stage: 'gone', error: null, failedSlides: 0 }) : null
  const rows = items.map((item) => ({ item, status: statusOf(item.postId) }))
  const finished = rows.filter((row) => row.status && !BULK_STAGES[row.status.stage].spin).length

  return (
    <div className="space-y-3">
    <ToolResult icon={Layers} label={t('bulkContent', { count: items.length })}>
      <div aria-live="polite" className="mb-3 space-y-0.5">
        <p className="text-sm font-medium text-ink">
          {!data
            ? t('loadingStatus')
            : finished === items.length
              ? t('allDone')
              : t('processed', { finished, count: items.length })}
        </p>
        <p className="text-xs text-ink-muted">{t('autoHint')}</p>
      </div>

      <ul className="divide-y divide-hairline rounded-xl border border-hairline">
        {rows.map(({ item, status }) => (
          <BulkRow key={item.postId} item={item} status={status} onRetried={refresh} />
        ))}
      </ul>

      <button type="button" onClick={() => setScheduling((value) => !value)} aria-expanded={scheduling} className={`${SECONDARY} mt-3`}>
        {scheduling ? t('closeSchedule') : t('schedule')}
      </button>

      {pollError && (
        <div className="mt-2 flex items-center gap-2">
          <ErrorText>{t('statusError')}</ErrorText>
          <button type="button" onClick={refresh} className={GHOST}>
            <RotateCw size={12} aria-hidden="true" />
            {t('retry')}
          </button>
        </div>
      )}

      {errors.length > 0 && (
        <div className="mt-2 space-y-1">
          {errors.map((line) => (
            <ErrorText key={line}>{line}</ErrorText>
          ))}
        </div>
      )}
    </ToolResult>
    {scheduling && <ScheduleCard sessionId={context.sessionId} messageId={context.messageId} cardId={cardId} />}
    </div>
  )
}

function BulkRow({
  item,
  status,
  onRetried,
}: {
  item: BulkItem
  status: BulkStatus | null
  /** Polls again, so the retried job's new stage shows up and keeps moving. */
  onRetried: () => void
}) {
  const t = useTranslations('mimo.cards')
  const [retrying, startRetry] = useTransition()
  const [retryError, setRetryError] = useState<string | null>(null)
  const storageFull = useStorageFull()
  const stage = status ? BULK_STAGES[status.stage] : null
  const retryable = status?.stage === 'failed' || status?.stage === 'cancelled'

  const retry = () => {
    setRetryError(null)
    startRetry(async () => {
      const failure = await retryContentJobAction(item.postId).catch(() => t('failed'))
      setRetryError(storageFull(failure) ? null : failure)
      onRetried()
    })
  }

  return (
    <li className="px-3 py-2.5">
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{item.title}</span>
          <span className={`mt-0.5 flex items-center gap-1.5 text-xs ${stage?.tone ?? 'text-ink-muted'}`}>
            {(!stage || stage.spin) && <LoaderCircle size={12} className="shrink-0 animate-spin" aria-hidden="true" />}
            {status?.stage === 'done' && <Check size={12} className="shrink-0" aria-hidden="true" />}
            {status?.stage === 'failed' && <CircleAlert size={12} className="shrink-0" aria-hidden="true" />}
            <span className="min-w-0">
              {!status ? t('loadingStatus') : status.stage === 'failed' && status.error ? t('failure', { error: status.error }) : t(`stages.${status.stage}`)}
            </span>
          </span>
          {status?.stage === 'failed' && isStorageFull(status.error) && (
            <Link href={STORAGE_CLEANUP_HREF} className="mt-0.5 inline-block text-xs font-medium text-accent underline underline-offset-2 hover:text-accent-deep">
              {t('cleanup')}
            </Link>
          )}
          {status?.stage === 'done' && status.failedSlides > 0 && (
            <span className="mt-0.5 block text-xs text-amber-700">{t('failedSlides', { count: status.failedSlides })}</span>
          )}
        </span>
        {status?.stage === 'done' && (
          <Link href={`/buat?id=${item.postId}`} className={LINK}>
            {t('viewContent')}
            <ExternalLink size={12} aria-hidden="true" />
          </Link>
        )}
        {status?.stage === 'review' && (
          <Link href={`/buat?id=${item.postId}`} className={LINK}>
            {t('openCreate')}
            <ExternalLink size={12} aria-hidden="true" />
          </Link>
        )}
        {retryable && (
          <button type="button" disabled={retrying} onClick={retry} className={`${GHOST} -my-1 shrink-0`}>
            {retrying ? <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> : <RotateCw size={12} aria-hidden="true" />}
            {t('retry')}
          </button>
        )}
      </div>
      {retryError && (
        <div className="mt-1">
          <ErrorText>{retryError}</ErrorText>
        </div>
      )}
    </li>
  )
}

const CONFIRM_STATES = {
  saved: { className: 'bg-emerald-50 text-emerald-700' },
  cancelled: { className: 'bg-zinc-100 text-ink-muted' },
} as const

/** Mimo's proposal that writes to the account: nothing is saved until the owner picks Simpan. */
function ToolConfirmCard({ part, context }: { part: Extract<ChatPart, { type: 'confirm' }>; context: CardContext }) {
  const t = useTranslations('mimo.cards')
  const [pending, setPending] = useState<'accept' | 'cancel' | null>(null)
  const [, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const { sessionId, messageId } = context
  const where = part.kind !== 'auto_dm_rule' ? { href: '/brand', label: t('viewBrand') } : { href: '/balasan', label: t('viewReplies') }

  const resolve = (accept: boolean) => {
    if (!sessionId) return
    setPending(accept ? 'accept' : 'cancel')
    startTransition(async () => {
      setError(await resolveConfirmAction(sessionId, messageId, part.id, accept).catch(() => t('failed')))
      setPending(null)
    })
  }

  return (
    <section className="rounded-2xl border border-accent/30 bg-paper">
      <div className="flex items-center gap-2 border-b border-hairline px-4 py-2.5">
        <h3 className="text-sm font-semibold text-ink">{part.title}</h3>
        {part.state !== 'pending' && (
          <span className={`ml-auto rounded-md px-1.5 py-0.5 text-[11px] font-medium ${CONFIRM_STATES[part.state].className}`}>
            {t(`confirmStates.${part.state}`)}
          </span>
        )}
      </div>
      <ul className="space-y-1 px-4 py-3 text-sm text-ink">
        {part.lines.map((line) => (
          <li key={line} className="break-words">
            {line}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 border-t border-hairline px-4 py-3">
        {part.state === 'pending' ? (
          <>
            <button type="button" disabled={pending !== null || !sessionId} onClick={() => resolve(true)} className={PRIMARY}>
              {pending === 'accept' && <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />}
              {t('save')}
            </button>
            <button type="button" disabled={pending !== null || !sessionId} onClick={() => resolve(false)} className={GHOST}>
              {t('cancel')}
            </button>
            <span className="text-xs text-ink-muted">{t('saveHint')}</span>
          </>
        ) : part.state === 'saved' ? (
          <Link href={where.href} className="text-xs font-medium text-accent hover:underline">
            {where.label}
          </Link>
        ) : (
          <span className="text-xs text-ink-muted">{t('unchanged')}</span>
        )}
      </div>
      {error && (
        <div className="px-4 pb-3">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
    </section>
  )
}
