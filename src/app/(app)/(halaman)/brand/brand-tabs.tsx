'use client'

import { useTranslations } from 'next-intl'
import { Images, Palette, PenLine } from 'lucide-react'
import { createContext, useContext, useState, type KeyboardEvent, type ReactNode } from 'react'

export const BRAND_TABS = ['referensi', 'visual', 'strategi'] as const
export type BrandTab = (typeof BRAND_TABS)[number]

/** The tab's data-tour, so a tour step can open it (TourStep.reveal). */
export const brandTabTarget = (tab: BrandTab) => `brand-tab-${tab}`

const isBrandTab = (value: unknown): value is BrandTab => typeof value === 'string' && (BRAND_TABS as readonly string[]).includes(value)

const TabContext = createContext<BrandTab>('referensi')

/** The tab the Brand page shows; the brand form hides the sections of the other tabs but keeps their edits. */
export const useBrandTab = () => useContext(TabContext)

const ICONS = { referensi: Images, visual: Palette, strategi: PenLine }

/**
 * Brand's three tabs: design references first (what decides how the posts look), then the visual kit, then the
 * content strategy and writing. Every panel stays mounted, so an edit is kept when the owner switches tabs; the
 * tab is in the address (?tab=visual) so a link can open one.
 */
export function BrandTabs({ initial, referenceCount, children }: { initial: string | undefined; referenceCount: number; children: ReactNode }) {
  const t = useTranslations('brand.tabs')
  const [tab, setTab] = useState<BrandTab>(isBrandTab(initial) ? initial : 'referensi')

  function open(next: BrandTab) {
    setTab(next)
    const url = new URL(window.location.href)
    if (next === 'referensi') url.searchParams.delete('tab')
    else url.searchParams.set('tab', next)
    window.history.replaceState(null, '', url)
  }

  /** The arrow keys move between the tabs, Home and End go to the first and last (the ARIA tabs pattern). */
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = BRAND_TABS.indexOf(tab)
    const last = BRAND_TABS.length - 1
    const target = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key]
    if (target === undefined) return
    event.preventDefault()
    const next = BRAND_TABS[target]
    open(next)
    document.getElementById(`tab-${next}`)?.focus()
  }

  return (
    <TabContext.Provider value={tab}>
      {/* The page's own background across the full width while it sticks, so content scrolling under it is hidden. */}
      <div className="sticky top-0 z-20 -mx-4 -mt-2 bg-paper/95 px-4 py-2 backdrop-blur md:-mx-8 md:px-8">
      <div data-tour="brand-tab" role="tablist" aria-label={t('label')} onKeyDown={onKeyDown} className="grid grid-cols-3 gap-1 rounded-xl border border-hairline bg-zinc-100/95 p-1 sm:inline-grid sm:grid-cols-[repeat(3,auto)]">
        {BRAND_TABS.map((key) => {
          const Icon = ICONS[key]
          const selected = tab === key
          return (
            <button key={key} data-tour={brandTabTarget(key)} type="button" role="tab" id={`tab-${key}`} aria-selected={selected} aria-controls={`panel-${key}`} tabIndex={selected ? 0 : -1} onClick={() => open(key)}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-center text-xs leading-tight transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
                selected ? 'bg-white font-semibold text-accent shadow-[0_1px_2px_rgb(43_33_160/0.08)]' : 'font-medium text-ink-muted hover:bg-white/70 hover:text-ink'
              }`}>
              <Icon size={16} aria-hidden="true" className="hidden sm:block" />
              {t(key)}
              {key === 'referensi' && (
                <span className={`rounded-full px-1.5 text-xs ${selected ? 'bg-accent text-white' : 'bg-accent-soft text-accent'}`}>{referenceCount}</span>
              )}
            </button>
          )
        })}
      </div>
      </div>
      {children}
    </TabContext.Provider>
  )
}

/** One tab's own content; hidden, not removed, while another tab is open. */
export function BrandTabPanel({ tab, children }: { tab: BrandTab; children: ReactNode }) {
  const current = useBrandTab()
  return (
    <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} hidden={current !== tab} className="space-y-10">
      {children}
    </div>
  )
}

/** The design references' lead: why they matter most, and what makes a good one. */
export function ReferencesIntro({ count }: { count: number }) {
  const t = useTranslations('brand.tabs')
  return (
    <div className="rounded-2xl border border-accent/30 bg-gradient-to-br from-accent-soft/60 to-white p-5">
      <p className="text-xs font-semibold tracking-wide text-accent uppercase">{t('introLabel')}</p>
      <h2 className="mt-1 text-xl font-semibold tracking-tight text-zinc-900">{t('introTitle')}</h2>
      <p className="mt-1 max-w-2xl text-sm text-zinc-600">{t('introText')}</p>
      <ul className="mt-3 grid gap-2 text-sm text-zinc-700 sm:grid-cols-3">
        {(['tip1', 'tip2', 'tip3'] as const).map((key) => (
          <li key={key} className="rounded-lg bg-white/80 px-3 py-2 ring-1 ring-zinc-200">{t(key)}</li>
        ))}
      </ul>
      {count === 0 && <p className="mt-3 text-sm font-medium text-accent">{t('empty')}</p>}
    </div>
  )
}
