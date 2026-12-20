'use client'

import { useTranslations } from 'next-intl'
import { ExternalLink, LoaderCircle } from 'lucide-react'
import Link from 'next/link'
import { useState, useTransition, type ReactNode } from 'react'
import type { AutoDmRuleInput } from '@/lib/auto-dm-rules'
import type { ChatPart } from '@/lib/chat-options'
import type { ContentStrategy } from '@/lib/strategy-options'
import { resolveConfirmAction } from './actions'
import { Bullets, ErrorText, GHOST, NUMBER, PRIMARY, type CardContext } from './card-frame'

type ConfirmPart = Extract<ChatPart, { type: 'confirm' }>

/** What would change, drawn by its kind. The lines stay what Mimo itself reads back. */
function ConfirmBody({ part }: { part: ConfirmPart }) {
  switch (part.kind) {
    case 'strategy':
      return <StrategyBody strategy={part.payload} />
    case 'auto_dm_rule':
      return <RuleBody rule={part.payload} />
    case 'design_rules':
      return <Bullets items={[...new Set(part.lines.map((line) => line.replace(/^\s*[-•*]\s+/, '')))]} />
  }
}

function StrategyBody({ strategy }: { strategy: ContentStrategy }) {
  const t = useTranslations('mimo.cards')
  const focus = useTranslations('brand.focus')
  const facts = [
    { label: t('tone'), value: strategy.tone },
    { label: t('focus'), value: focus(strategy.focus) },
    { label: t('frequency'), value: t('postsPerWeek', { count: strategy.postsPerWeek }) },
  ].filter((fact) => fact.value)
  return (
    <div className="space-y-4">
      <p className="text-sm break-words text-ink">{strategy.identity}</p>
      <div>
        <h4 className="text-xs font-semibold text-ink-muted">{t('pillars')}</h4>
        <ul className="mt-2 space-y-3">
          {strategy.pillars.map((pillar) => (
            <li key={pillar.id}>
              <p className="flex items-baseline justify-between gap-3 text-sm font-semibold text-ink">
                <span className="min-w-0 break-words">{pillar.name}</span>
                <span className="shrink-0 tabular-nums">{pillar.share}%</span>
              </p>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-zinc-100" aria-hidden="true">
                <span className="block h-full rounded-full bg-accent" style={{ width: `${pillar.share}%` }} />
              </span>
              {pillar.detail && <p className="mt-1 text-xs break-words text-ink-muted">{pillar.detail}</p>}
            </li>
          ))}
        </ul>
      </div>
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-3">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt className="text-xs font-semibold text-ink-muted">{fact.label}</dt>
            <dd className="mt-0.5 text-sm break-words text-ink">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** The rule as the customer lives it, in the order the messages go out. */
function RuleBody({ rule }: { rule: AutoDmRuleInput }) {
  const t = useTranslations('mimo.cards.rule')
  return (
    <>
      <p className="text-sm font-semibold break-words text-ink">{rule.name}</p>
      <ol className="mt-3">
        {[
          <RuleStep key="trigger" title={t(rule.matchAny ? 'anyComment' : 'keywordComment')}>
            {!rule.matchAny && (
              <span className="flex flex-wrap gap-1">
                {rule.keywords.map((word) => <span key={word} className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">{word}</span>)}
              </span>
            )}
            <span className="block text-xs text-ink-muted">{t(rule.dmTrigger ? 'allPostsAndDm' : 'allPosts')}</span>
          </RuleStep>,
          rule.publicReply && <RuleStep key="reply" title={t('publicReply')}>{rule.publicReplies.map((reply, index) => <Bubble key={index}>{reply}</Bubble>)}</RuleStep>,
          rule.opener && <RuleStep key="opener" title={t('opener')}><Bubble button={rule.openerButton}>{rule.openerText}</Bubble></RuleStep>,
          rule.followGate && <RuleStep key="follow" title={t('follow')}><Bubble button={rule.followButton}>{rule.followText}</Bubble></RuleStep>,
          <RuleStep key="main" title={t('main')}><Bubble button={rule.linkButton ? rule.linkText : ''} url={rule.linkUrl}>{rule.mainText}</Bubble></RuleStep>,
        ].filter(Boolean).map((step, index, steps) => (
          <li key={index} className="flex gap-3">
            <span className="flex flex-col items-center">
              <span className={NUMBER} aria-hidden="true">{index + 1}</span>
              {index < steps.length - 1 && <span className="my-1 w-px flex-1 bg-hairline" aria-hidden="true" />}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </>
  )
}

const RuleStep = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="min-w-0 flex-1 space-y-1.5 pb-4">
    <p className="text-xs leading-5 font-semibold text-ink-muted">{title}</p>
    {children}
  </div>
)

/** A message as the customer gets it, with its button. */
const Bubble = ({ button, url, children }: { button?: string; url?: string; children: ReactNode }) => (
  <div className="w-fit max-w-full rounded-xl bg-zinc-100 px-3 py-2 text-sm text-ink">
    <p className="break-words whitespace-pre-line">{children}</p>
    {button && (
      <p className="mt-2 flex items-center justify-center gap-1 rounded-lg bg-paper px-3 py-1.5 text-xs font-semibold text-accent">
        {button}
        {url && <ExternalLink size={12} aria-hidden="true" />}
      </p>
    )}
    {button && url && <p className="mt-1 text-xs break-all text-ink-muted">{url}</p>}
  </div>
)

const CONFIRM_STATES = {
  saved: { className: 'bg-emerald-50 text-emerald-700' },
  cancelled: { className: 'bg-zinc-100 text-ink-muted' },
} as const

/** Mimo's proposal that writes to the account: nothing is saved until the owner picks Simpan. */
export function ToolConfirmCard({ part, context }: { part: ConfirmPart; context: CardContext }) {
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
        <h3 className="text-sm font-semibold text-ink">{t(`confirmTitles.${part.kind}`)}</h3>
        {part.state !== 'pending' && (
          <span className={`ml-auto rounded-md px-1.5 py-0.5 text-[11px] font-medium ${CONFIRM_STATES[part.state].className}`}>
            {t(`confirmStates.${part.state}`)}
          </span>
        )}
      </div>
      <div className="px-4 py-3">
        <ConfirmBody part={part} />
      </div>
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
