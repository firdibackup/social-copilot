'use client'

import { useTranslations } from 'next-intl'
import { Check, ChevronDown, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { MediaImage } from '@/components/media-image'
import { REFERENCES_CHANGED } from '@/app/(app)/(halaman)/brand/references-panel'
import type { BrandReference, ReferenceLabel } from '@/lib/brand-options'
import { AUTO_REFERENCE, packReference } from '@/lib/content-basics'
import type { DesignStyleId } from '@/lib/design-styles'
import type { TemplatePack } from '@/lib/template-options'
import { matchesPack } from '@/lib/template-search'

/** A pack as /api/content/references sends it (ShownPack): its slides' signed links. */
export type Pack = TemplatePack & { urls: Record<'cover' | 'isi' | 'cta', string> }

export interface AcuanData {
  groups: BrandReference[]
  packs: Pack[]
  /** The brand's design style, which the template lists start filtered to. */
  style: DesignStyleId
}

/** Signed URLs last an hour; what was loaded a minute ago is reused. */
const FRESH_MS = 60_000

async function fetchAcuan(): Promise<AcuanData> {
  const response = await fetch('/api/content/references', { cache: 'no-store' })
  if (!response.ok || response.redirected) throw new Error('references_unavailable')
  return response.json()
}

/**
 * The account's references and Carousely's template packs, reloaded when a reference is added anywhere.
 * `onLoaded` gets each answer and the group just added since the previous one, if any.
 */
export function useAcuanData(enabled: boolean, onLoaded: (data: AcuanData, added: string | null) => void) {
  const [data, setData] = useState<AcuanData | null>(null)
  const [error, setError] = useState(false)
  const loadedAt = useRef(0)
  const known = useRef<Set<string> | null>(null)
  const latest = useRef(onLoaded)
  useEffect(() => {
    latest.current = onLoaded
  })

  // The request and what its answer does are apart, so the effect below only subscribes to a promise.
  const apply = useCallback((next: AcuanData) => {
    loadedAt.current = Date.now()
    const added = known.current ? next.groups.find((group) => !known.current!.has(group.id))?.id ?? null : null
    known.current = new Set(next.groups.map((group) => group.id))
    setData(next)
    setError(false)
    latest.current(next, added)
  }, [])
  const fail = useCallback(() => setError(true), [])
  const load = useCallback(() => fetchAcuan().then(apply, fail), [apply, fail])

  useEffect(() => {
    if (!enabled) return
    if (Date.now() - loadedAt.current >= FRESH_MS) fetchAcuan().then(apply, fail)
    const reload = () => void load()
    window.addEventListener(REFERENCES_CHANGED, reload)
    return () => window.removeEventListener(REFERENCES_CHANGED, reload)
  }, [apply, fail, load, enabled])

  return { data, error, loading: data === null && !error, retry: () => void load() }
}

export type AcuanState = ReturnType<typeof useAcuanData>

/** An Acuan entry as the panels show it: its name and its slides, Cover to CTA. */
export function shownOf(data: AcuanData | null, value: string): { name: string; slides: { url: string; role: ReferenceLabel }[] } | null {
  if (!data || !value || value === AUTO_REFERENCE) return null
  const group = data.groups.find((item) => item.id === value)
  if (group) return { name: group.sourceLabel || group.description, slides: group.images.map((image) => ({ url: image.url, role: image.label })) }
  const pack = data.packs.find((item) => packReference(item.id) === value)
  if (pack) return { name: pack.title, slides: (['cover', 'isi', 'cta'] as const).map((role) => ({ url: pack.urls[role], role })) }
  return null
}

/** The first three slides of one entry side by side, each tagged with its role. */
export function SlideStrip({ slides }: { slides: { url: string; role: ReferenceLabel }[] }) {
  const roleText = useTranslations('editor.referenceRoles')
  return (
    <span className="grid grid-cols-3 gap-1">
      {slides.slice(0, 3).map((slide, index) => (
        <span key={`${slide.url}-${index}`} className="relative">
          <MediaImage src={slide.url} className="aspect-[4/5] w-full rounded-md bg-zinc-100 object-cover" />
          <span className="absolute top-1 left-1 rounded bg-zinc-900/80 px-1 py-0.5 text-[10px] font-medium text-white">{roleText(slide.role)}</span>
        </span>
      ))}
    </span>
  )
}

/** The packs that match a search and a style ('' for every style). */
export function usePackFilter(packs: Pack[], query: string, style: DesignStyleId | '') {
  const styleText = useTranslations('common.design.styles')
  return useMemo(
    () => packs.filter((pack) => (!style || pack.style === style) && matchesPack(pack.title, styleText(`${pack.style}.label`), query)),
    [packs, query, style, styleText],
  )
}

export function LoadError({ retry }: { retry: () => void }) {
  const t = useTranslations('editor.acuan')
  return (
    <p role="alert" className="text-xs text-red-700">
      {t('failed')}{' '}
      <button type="button" onClick={retry} className="underline">{t('retry')}</button>
    </p>
  )
}

export function SearchField({ value, onChange, large = false }: { value: string; onChange: (value: string) => void; large?: boolean }) {
  const t = useTranslations('editor.acuan')
  return (
    <label className="relative min-w-0 flex-1">
      <span className="sr-only">{t('search')}</span>
      <Search size={large ? 16 : 14} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-soft" />
      <input value={value} onChange={(event) => onChange(event.target.value)} placeholder={t('searchHint')}
        className={`w-full rounded-lg border border-hairline bg-white pr-2 pl-9 focus:border-accent focus:outline-none ${large ? 'py-2.5 text-sm' : 'py-1.5 text-xs'}`} />
    </label>
  )
}

export function GroupOption({ selected, onClick, group }: { selected: boolean; onClick: () => void; group: BrandReference }) {
  const t = useTranslations('editor.acuan')
  return (
    <button type="button" aria-pressed={selected} onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg border-2 p-2 text-left transition-colors ${selected ? 'border-accent bg-accent-soft/40' : 'border-hairline hover:bg-zinc-50'}`}>
      <span className="flex shrink-0 gap-1">
        {group.images.slice(0, 3).map((image) => <MediaImage key={image.id} src={image.url} className="h-12 w-10 rounded bg-zinc-100 object-cover" />)}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-medium text-ink">{group.sourceLabel || group.description}</span>
        <span className="block text-[11px] text-ink-muted">{t('slides', { count: group.images.length })}</span>
      </span>
      <span className="ml-auto"><SelectMark selected={selected} /></span>
    </button>
  )
}

/** "Dipakai" with a tick when picked, "Pakai" when not: says what a tap does. */
export function SelectMark({ selected }: { selected: boolean }) {
  const t = useTranslations('editor.acuan')
  return selected ? (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-medium text-white">
      <Check size={12} strokeWidth={3} aria-hidden="true" />{t('inUse')}
    </span>
  ) : (
    <span className="shrink-0 rounded-full border border-zinc-300 px-2 py-0.5 text-[11px] font-medium text-ink-muted">{t('use')}</span>
  )
}

const CHIP = 'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-hairline bg-zinc-50 px-2 py-1 text-xs text-ink-muted hover:bg-zinc-100'
/** The chip as the one choice a card wants noticed: Mimo's bulk plan, where the design was easy to miss. */
const SPOTLIGHT_CHIP =
  'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-accent bg-paper px-3 py-2 text-sm text-ink shadow-sm ring-4 ring-accent/15 transition-colors hover:bg-accent-soft/40 disabled:opacity-60'

/** A composer chip that opens a panel in a dialog: Mimo's bulk plan, and Buat on a narrow screen. */
/** `tour`, `summaryTour`: the data-tour of the chip and of its summary (Buat's "desain" and "desain-template" steps point at them on a phone, where the panel is behind the chip). */
export function AcuanChip({ label, summary, className = '', tour, summaryTour, spotlight = false, children }: { label?: string; summary: string; className?: string; tour?: string; summaryTour?: string; spotlight?: boolean; children: ReactNode }) {
  const t = useTranslations('editor.acuan')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button data-tour={tour} type="button" onClick={() => { setOpen(true); dialogRef.current?.showModal() }} className={`${spotlight ? SPOTLIGHT_CHIP : CHIP} ${className}`}>
        {label ?? t('chip')} <span data-tour={summaryTour} className={`${spotlight ? 'max-w-64' : 'max-w-48'} truncate font-medium text-ink`}>{summary}</span>
        <ChevronDown size={spotlight ? 14 : 12} aria-hidden="true" className={`shrink-0 ${spotlight ? 'text-accent' : ''}`} />
      </button>
      <dialog ref={dialogRef} onClose={() => setOpen(false)} aria-label={t('title')}
        className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
        <div className="relative max-h-[85vh] overflow-y-auto p-5 [scrollbar-width:thin]">
          <button type="button" onClick={() => dialogRef.current?.close()} aria-label={t('close')}
            className="absolute top-3 right-3 rounded-full p-1.5 text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
            <X size={18} aria-hidden="true" />
          </button>
          {open && children}
        </div>
      </dialog>
    </>
  )
}
