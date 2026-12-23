'use client'

import { Check, ChevronDown, CircleAlert, ExternalLink, FileText, Layers, LoaderCircle, Palette, RotateCw, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useMemo, useState, useTransition } from 'react'
import type { Locale } from '@/i18n/locale-config'
import { isStorageFull, STORAGE_CLEANUP_HREF, useStorageFull } from '@/components/storage-full'
import { formatCreditShare, TASK_CREDITS } from '@/lib/billing-options'
import {
  BULK_ANGLE_MAX_LENGTH,
  BULK_TITLE_MAX_LENGTH,
  bulkItemCost,
  type BulkDesign,
  type BulkEdit,
  type BulkItem,
  type BulkPlanItem,
  type BulkSettings,
  type BulkStage,
  type BulkStatus,
  type ChatPart,
} from '@/lib/chat-options'
import { AUTO_PRODUCT, AUTO_REFERENCE } from '@/lib/content-basics'
import { DENSITY_ORDER, isTextDensity } from '@/lib/density-options'
import { brandTint } from '@/lib/template-brand'
import { AcuanPoolPanel, useAcuanPool, usePoolSummary } from '../buat/acuan-pool-panel'
import { retryContentJobAction } from '../buat/content-actions'
import { AUTO_TEMPLATE, chosenTemplate, DesignPanel, rememberTemplate, useEditorDesign, useLastTemplate, type DesignChoice } from '../buat/design-panel'
import { AcuanChip } from '../buat/reference-picker'
import { cancelBulkAction, startBulkAction } from './actions'
import { ErrorText, GHOST, NUMBER, PRIMARY, SECONDARY, ToolResult, type CardContext } from './card-frame'
import { useMimoScope } from './mimo-provider'
import { ScheduleCard } from './schedule-card'
import { useBulkStatus } from './use-bulk-status'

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
export function BulkCard({ part, context }: { part: Extract<ChatPart, { type: 'bulk' }>; context: CardContext }) {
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
  // Buat's Desain panel, with the same remembered choice and Acuan pool. Loaded only while the plan can still
  // change: a chat keeps many old cards.
  const designText = useTranslations('editor.design')
  const kindText = useTranslations('editor.templates.kinds')
  const { scope } = useMimoScope()
  const pool = useAcuanPool(scope, part.state === 'proposed')
  const poolSummary = usePoolSummary(pool)
  const [stored, setDesign] = useEditorDesign(undefined)
  // Colours belong to this card and start at the template's own: a pack forced into the brand's colours came out
  // dark on some slides and cream on others (owner, 2026-12-23). The rest of the choice is Buat's, remembered.
  const [colors, setColors] = useState<Pick<DesignChoice, 'original' | 'palette'>>({ original: true, palette: null })
  const design = useMemo(() => ({ ...stored, ...colors }), [stored, colors])
  const changeDesign = ({ original, palette, ...rest }: Partial<DesignChoice>) => {
    if (original !== undefined || palette !== undefined) setColors((current) => ({ original: original ?? current.original, palette: palette === undefined ? current.palette : palette }))
    if (Object.keys(rest).length > 0) setDesign(rest)
  }
  const lastTemplate = useLastTemplate(scope)
  const { brand } = context
  const tint = useMemo(() => brandTint(brand.colors), [brand.colors])
  const owner = useMemo(() => ({ handle: brand.handle, brand: brand.name, website: brand.website }), [brand.handle, brand.name, brand.website])
  const suggested = chosenTemplate({ ...design, slug: AUTO_TEMPLATE }, null, plan[0]?.title ?? '', lastTemplate)
  const designSummary = design.mode === 'ai'
    ? `${designText('ai.label')} · ${poolSummary}`
    : designText('chipTemplate', { name: design.slug === AUTO_TEMPLATE ? (design.kind ? `${designText('auto')} · ${kindText(design.kind)}` : designText('auto')) : chosenTemplate(design, null, '', lastTemplate).name[locale === 'en' ? 'en' : 'id'] })

  // Only the mode changes the price; the set is picked per post at Setuju.
  const costDesign: BulkDesign | undefined = design.mode === 'template' ? { mode: 'template', slug: suggested.slug, original: design.original, pickedBy: 'ai' } : undefined
  const totalShare = quotaShare(
    plan.reduce((sum, item) => sum + bulkItemCost(starting ? item : { ...item, design: costDesign }, data?.rates), 0),
    data?.planCredits, locale, t,
  )
  // On the free trial the plan counts free posts, not a share of a quota.
  const trialTotal = data?.trial != null ? t('trialTotal', { count: plan.length, left: data.trial }) : null
  const missingTitle = plan.some((item) => !item.ideaId && !item.title.trim())

  const update = (key: string, change: Partial<Pick<BulkPlanItem, 'title' | 'angle'>>) =>
    setPlan((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)))
  const remove = (key: string) => setPlan((current) => (current.length > 1 ? current.filter((item) => item.key !== key) : current))

  /** Each post's design, as Buat would pick it for one post after another: the pool's next Acuan, or a template set. */
  const designsOf = (items: BulkPlanItem[]): BulkDesign[] => {
    if (design.mode === 'ai') {
      return pool.nextMany(items.length).map((reference) => ({ mode: 'ai', referenceId: (reference ?? AUTO_REFERENCE) || null }))
    }
    let last = lastTemplate
    const designs = items.map((item): BulkDesign => {
      const set = chosenTemplate(design, null, item.title, last)
      last = set.slug
      return { mode: 'template', slug: set.slug, original: design.original, pickedBy: design.slug === AUTO_TEMPLATE ? 'ai' : 'user' }
    })
    if (last) rememberTemplate(scope, last)
    return designs
  }

  const run = (kind: 'start' | 'cancel') => {
    if (!sessionId || pending) return
    const designs = kind === 'start' && !starting ? designsOf(plan) : []
    setPending(kind)
    setError(null)
    startTransition(async () => {
      const edits: BulkEdit[] = starting ? [] : plan.map(({ key, title, angle }, index) => ({ key, title, angle, design: designs[index] }))
      const result =
        kind === 'start'
          ? startBulkAction(sessionId, messageId, part.id, edits, starting ? settings : { ...settings, palette: colors.palette, original: colors.original })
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
            {/* Spotlit, and pointed at once by a tour: owners missed that this chip chooses the look of every post (owner, 2026-12-23). */}
            <div data-tour="massal-desain" className="min-w-0 rounded-xl border border-accent/40 bg-accent-soft/30 p-2.5 text-xs text-ink-muted">
              <span className="flex items-center gap-1.5 font-semibold text-ink">
                <Palette size={14} className="text-accent" aria-hidden="true" />
                {t('design')}
              </span>
              <span className="mt-0.5 block">{t('designHint')}</span>
              {/* Buat's Desain panel in a dialog: Template Carousely, or Desain AI with its Acuan pool. */}
              <div className="mt-2 flex min-h-9 items-center">
                {/* The field's own label already says Desain. */}
                <AcuanChip label="" summary={designSummary} spotlight>
                  <DesignPanel
                    choice={design}
                    onChange={changeDesign}
                    aiOriginal
                    tint={tint}
                    owner={owner}
                    suggested={suggested}
                    acuan={<AcuanPoolPanel pool={pool} instagramUsername={brand.instagram} labelCredits={TASK_CREDITS.reference_labels} />}
                    disabled={!editable}
                  />
                </AcuanChip>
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
        {trialTotal ? <span className="ml-auto text-xs text-ink-muted">{trialTotal}</span>
          : totalShare && <span className="ml-auto text-xs text-ink-muted">{t('estimatedTotal', { share: totalShare })}</span>}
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
      <span className={`mt-1.5 ${NUMBER}`}>
        {number}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        {titleEditable ? (
          <textarea
            rows={2}
            value={item.title}
            maxLength={BULK_TITLE_MAX_LENGTH}
            onChange={(event) => onChange({ title: event.target.value.replace(/\s*\n\s*/g, ' ') })}
            aria-label={t('titleNumber', { number })}
            placeholder={t('title')}
            className={`${FIELD} field-sizing-content resize-none font-semibold`}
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
          <textarea
            rows={2}
            value={item.angle}
            maxLength={BULK_ANGLE_MAX_LENGTH}
            onChange={(event) => onChange({ angle: event.target.value.replace(/\s*\n\s*/g, ' ') })}
            aria-label={t('angleNumber', { number })}
            placeholder={t('anglePlaceholder')}
            className={`${FIELD} field-sizing-content resize-none text-xs`}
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
