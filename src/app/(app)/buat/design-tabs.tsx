'use client'

import { Check, CircleHelp, LayoutTemplate, Sparkles, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react'
import { onTourStep, tourOnShow } from '@/lib/tour-events'
import { readStored, subscribe, writeStored, type DesignMode } from './design-panel'

const MODES: readonly DesignMode[] = ['ai', 'template']
const ICONS = { ai: Sparkles, template: LayoutTemplate }
const seenKey = (scope: string) => `carousely:beda-desain:${scope}`

/** What a carousel of the length on show takes, as written on the page; null where quota doesn't count (a free account). */
export interface DesignCosts { ai: string; template: string; cheaper: boolean }

/**
 * The explanation under the tabs, shared by the page and its dialog. It opens by itself once per account, when Template
 * is first opened, unless the tour has just told it.
 */
export function useDesignTabs(scope: string) {
  const [explained, setExplained] = useState(false)
  const seen = useSyncExternalStore(subscribe, () => readStored(seenKey(scope)), () => '1')
  useEffect(() => onTourStep((target) => {
    if (target) setExplained(false)
    if (target === 'desain-tab') writeStored(seenKey(scope), '1')
  }), [scope])
  return {
    opened(mode: DesignMode) {
      if (mode === 'template' && !seen && !tourOnShow()) {
        writeStored(seenKey(scope), '1')
        setExplained(true)
      }
    },
    explained,
    explain(open: boolean) {
      if (open) writeStored(seenKey(scope), '1')
      setExplained(open)
    },
  }
}
export type DesignTabsState = ReturnType<typeof useDesignTabs>

/** "Apa bedanya?": opens and closes the explanation under the tabs. */
export function DifferenceButton({ tabs, id }: { tabs: DesignTabsState; id: string }) {
  const t = useTranslations('editor.design.tabs')
  return (
    <button id={`${id}-beda`} type="button" aria-expanded={tabs.explained} aria-controls={`${id}-penjelasan`} onClick={() => tabs.explain(!tabs.explained)}
      className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
      <CircleHelp size={15} aria-hidden="true" />{t('difference')}
    </button>
  )
}

/**
 * Desain AI or Template Carousely, each with what it means, and one sentence (or the explanation) about the one on show.
 * The tab on show is the way in use: what was picked in it before comes back with it.
 */
export function DesignTabs({ tabs, mode, onMode, costs, disabled, id }: {
  tabs: DesignTabsState
  mode: DesignMode
  onMode: (mode: DesignMode) => void
  costs: DesignCosts | null
  disabled: boolean
  /** Ties the tabs to the panel `${id}-panel`. */
  id: string
}) {
  const t = useTranslations('editor.design.tabs')
  const view = (next: DesignMode) => {
    if (next !== mode) onMode(next)
    tabs.opened(next)
  }
  const note = useRef<HTMLDivElement>(null)
  // Opened near the bottom of a phone's page, it would end under the bar with the main button.
  useEffect(() => {
    if (tabs.explained) note.current?.scrollIntoView({ block: 'nearest' })
  }, [tabs.explained])
  const bold = (chunks: ReactNode) => <b className="font-semibold text-ink">{chunks}</b>

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const other = mode === 'ai' ? 'template' : 'ai'
    const next = { ArrowRight: other, ArrowLeft: other, Home: MODES[0], End: MODES[1] }[event.key] as DesignMode | undefined
    if (!next) return
    event.preventDefault()
    view(next)
    document.getElementById(`${id}-tab-${next}`)?.focus()
  }
  /** Back to the link that opens it, but only from inside: a click elsewhere keeps its own focus. */
  function close() {
    if (note.current?.contains(document.activeElement)) document.getElementById(`${id}-beda`)?.focus()
    tabs.explain(false)
  }

  return (
    <div onKeyDown={(event) => { if (event.key === 'Escape' && tabs.explained) { event.preventDefault(); event.stopPropagation(); close() } }}>
      <div role="tablist" aria-label={t('label')} onKeyDown={onKeyDown} className="grid grid-cols-[0.85fr_1.15fr] gap-1 rounded-xl bg-zinc-100 p-1 md:max-w-[420px]">
        {MODES.map((key) => {
          const Icon = ICONS[key]
          const on = key === mode
          return (
            <button key={key} id={`${id}-tab-${key}`} type="button" role="tab" aria-selected={on} aria-controls={`${id}-panel`} tabIndex={on ? 0 : -1} disabled={disabled} onClick={() => view(key)}
              className={`flex min-h-13 min-w-0 items-center justify-center gap-2.5 rounded-[9px] px-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 md:justify-start md:px-3 ${on
                ? 'bg-white text-accent-deep shadow-[0_0_0_1px_color-mix(in_srgb,var(--color-accent)_35%,transparent)]'
                : 'text-ink-muted enabled:hover:bg-hairline enabled:hover:text-ink'}`}>
              <Icon size={20} className="shrink-0 max-md:hidden" aria-hidden="true" />
              <span className="min-w-0">
                <span className="flex items-center gap-1 text-sm leading-5 font-semibold">
                  {t(`${key}.name`)}
                  {on && <span className="flex size-4 shrink-0 items-center justify-center rounded-full bg-accent text-white"><Check size={10} strokeWidth={3.5} aria-hidden="true" /><span className="sr-only">{t('inUse')}</span></span>}
                </span>
                <span className="block text-xs leading-4">{t(`${key}.short`)}</span>
              </span>
            </button>
          )
        })}
      </div>
      <div id={`${id}-penjelasan`}>
        {tabs.explained ? (
          <div ref={note} role="region" aria-label={t('difference')} className="relative mt-2.5 scroll-my-4 rounded-xl bg-accent-soft p-3 pr-11 md:p-4 md:pr-12">
            <dl className="grid grid-cols-2 gap-3 text-[13px] leading-snug md:gap-5">
              {MODES.map((key) => (
                <div key={key} className={`min-w-0 ${key === 'template' ? 'border-l border-accent/20 pl-3 md:pl-5' : ''}`}>
                  <dt className="font-semibold text-accent-deep">{t(`${key}.name`)}</dt>
                  <dd className="mt-1 text-pretty text-ink">{t(`${key}.explain`)}{costs && ` ${t('quota', { cost: costs[key] })}`}</dd>
                </div>
              ))}
            </dl>
            <button type="button" onClick={close} aria-label={t('closeDifference')} className="absolute top-0 right-0 flex size-11 items-center justify-center rounded-full text-accent-deep transition-colors hover:bg-white/60"><X size={16} aria-hidden="true" /></button>
          </div>
        ) : (
          <p className="mt-2 text-[13px] leading-snug text-pretty text-ink-muted">
            {t.rich(`${mode}.lead`, { b: bold })}{' '}
            {costs && (mode === 'ai'
              ? `${t('quota', { cost: costs.ai })}${costs.cheaper ? ` ${t('ai.cheaper')}` : ''}`
              : t(costs.cheaper ? 'template.quickCheaper' : 'template.quick', { cost: costs.template }))}
          </p>
        )}
      </div>
    </div>
  )
}
