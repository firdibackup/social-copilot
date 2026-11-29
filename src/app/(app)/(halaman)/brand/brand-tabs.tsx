'use client'

import { useTranslations } from 'next-intl'
import { Images, Palette, PenLine } from 'lucide-react'
import { createContext, useContext, useState, type ReactNode } from 'react'

export const BRAND_TABS = ['referensi', 'visual', 'strategi'] as const
export type BrandTab = (typeof BRAND_TABS)[number]

const isBrandTab = (value: unknown): value is BrandTab => typeof value === 'string' && (BRAND_TABS as readonly string[]).includes(value)

const TabContext = createContext<{ tab: BrandTab; open: (tab: BrandTab) => void; referenceCount: number }>({ tab: 'referensi', open: () => {}, referenceCount: 0 })

/** The tab the Brand page shows; the brand form hides the sections of the other tabs but keeps their edits. */
export const useBrandTab = () => useContext(TabContext).tab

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

  return (
    <TabContext.Provider value={{ tab, open, referenceCount }}>
      <div role="tablist" aria-label={t('label')} className="sticky top-0 z-20 grid grid-cols-3 gap-1 rounded-xl border border-zinc-200 bg-white/95 p-1 shadow-sm backdrop-blur sm:inline-grid sm:grid-cols-[repeat(3,auto)]">
        {BRAND_TABS.map((key) => {
          const Icon = ICONS[key]
          const selected = tab === key
          return (
            <button key={key} type="button" role="tab" id={`tab-${key}`} aria-selected={selected} aria-controls={`panel-${key}`} onClick={() => open(key)}
              className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-center text-xs leading-tight font-medium transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
                selected ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
              }`}>
              <Icon size={16} aria-hidden="true" className="hidden sm:block" />
              {t(key)}
              {key === 'referensi' && (
                <span className={`rounded-full px-1.5 text-xs ${selected ? 'bg-white/20 text-white' : 'bg-accent-soft text-accent'}`}>{referenceCount}</span>
              )}
            </button>
          )
        })}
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

/** On the Visual tab: the references decide the look more than the kit, so they are one click away. */
export function ReferencesShortcut() {
  const t = useTranslations('brand.tabs')
  const { open, referenceCount } = useContext(TabContext)
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/30 bg-accent-soft/40 px-4 py-3">
      <p className="text-sm text-zinc-700">{t('shortcutText', { count: referenceCount })}</p>
      <button type="button" onClick={() => { open('referensi'); window.scrollTo({ top: 0, behavior: 'smooth' }) }}
        className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white transition-colors hover:bg-zinc-800">
        <Images size={15} aria-hidden="true" />
        {t('shortcutButton')}
      </button>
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
