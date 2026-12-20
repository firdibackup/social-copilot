'use client'

import { useTranslations } from 'next-intl'
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { MediaImage } from '@/components/media-image'
import { AddReferences, REFERENCES_CHANGED } from '@/app/(app)/(halaman)/brand/references-panel'
import { MAX_REFERENCES, type BrandReference, type ReferenceLabel } from '@/lib/brand-options'
import { AUTO_REFERENCE, packReference } from '@/lib/content-basics'
import { DESIGN_STYLE_IDS, isDesignStyle, type DesignStyleId } from '@/lib/design-styles'
import type { TemplatePack } from '@/lib/template-options'
import { matchesPack } from '@/lib/template-search'

/** A pack as /api/content/references sends it (ShownPack): its slides' signed links. */
export type Pack = TemplatePack & { urls: Record<'cover' | 'isi' | 'cta', string> }

export interface AcuanData {
  groups: BrandReference[]
  packs: Pack[]
  /** The brand's design style, which the template lists start filtered to. */
  style: DesignStyleId
  /** The Acuan a post starts with: an own Instagram carousel, else a pack of the style ('' for none). */
  starting: string
  /** The pack picked in the showcase (`pack:<id>`), '' for none. */
  chosen: string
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

/**
 * One Acuan for one value (Mimo's bulk posts): a value still at AUTO_REFERENCE becomes the starting Acuan once
 * loaded, and a group just added becomes the value.
 */
export function useAcuan(value: string, onChange: (value: string) => void, enabled = true) {
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })
  return useAcuanData(enabled, (data, added) => {
    if (added) latest.current.onChange(added)
    else if (latest.current.value === AUTO_REFERENCE) latest.current.onChange(data.starting)
  })
}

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

interface PanelProps {
  acuan: AcuanState
  value: string
  onChange: (value: string) => void
  instagramUsername: string | null
  /** Credits one AI batch of grid tiles costs, shown when a grid is cut. */
  labelCredits: number
}

/**
 * One Acuan for Mimo's bulk posts: one of the owner's references or a Carousely template pack, a reference added
 * from an upload, a grid, their Instagram or another account, or none.
 */
export function AcuanPanel({ acuan, value, onChange, instagramUsername, labelCredits }: PanelProps) {
  const t = useTranslations('editor.acuan')
  const styleText = useTranslations('common.design.styles')
  const { data, error, loading, retry } = acuan
  const [picked, setTab] = useState<'mine' | 'templates' | null>(null)
  // Without references of their own, the owner starts on the templates.
  const tab = picked ?? (data && data.groups.length === 0 ? 'templates' : 'mine')
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const [style, setStyle] = useState<DesignStyleId | 'all' | ''>('')
  const shownStyle = style === 'all' ? '' : style || data?.style || ''
  const chosen = shownOf(data, value)
  const packs = usePackFilter(data?.packs ?? [], query, shownStyle)
  const permalinks = useMemo(() => new Set((data?.groups ?? []).map((group) => group.permalink).filter(Boolean)), [data])

  return (
    <div className="space-y-4 text-sm">
      <div className="pr-8">
        <h2 className="font-semibold text-ink">{t('title')}</h2>
        <p className="mt-0.5 text-xs text-ink-muted">{t('hintOne')}</p>
      </div>

      <div className="rounded-xl border border-hairline bg-white p-3" aria-live="polite">
        {chosen ? (
          <>
            <p className="mb-2 truncate text-xs font-medium text-ink">{chosen.name}</p>
            <SlideStrip slides={chosen.slides} />
            <button type="button" onClick={() => onChange('')} className="mt-2 text-xs text-ink-muted underline underline-offset-2 hover:text-ink">
              {t('without')}
            </button>
          </>
        ) : (
          <p className="text-xs text-ink-muted">{loading ? t('loading') : t('none')}</p>
        )}
      </div>

      {error && <LoadError retry={retry} />}

      <div>
        <button type="button" onClick={() => setAdding(!adding)} aria-expanded={adding} disabled={!data}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-zinc-300 px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-zinc-50 disabled:opacity-50">
          <Plus size={14} aria-hidden="true" />
          {t('add')}
        </button>
        {adding && data && (
          <div className="mt-2 space-y-3">
            <AddReferences room={MAX_REFERENCES - data.groups.length} permalinks={permalinks} instagramUsername={instagramUsername} labelCredits={labelCredits} />
          </div>
        )}
      </div>

      <div role="tablist" aria-label={t('title')} className="grid grid-cols-2 gap-1 rounded-lg bg-zinc-100 p-1">
        {(['mine', 'templates'] as const).map((key) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${tab === key ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}>
            {t(key, { count: key === 'mine' ? data?.groups.length ?? 0 : data?.packs.length ?? 0 })}
          </button>
        ))}
      </div>

      {tab === 'mine' ? (
        <ul className="space-y-2">
          {data && data.groups.length === 0 && <li className="text-xs text-ink-muted">{t('mineEmpty')}</li>}
          {data?.groups.map((group) => (
            <li key={group.id}>
              <GroupOption selected={value === group.id} onClick={() => onChange(group.id)} group={group} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2">
            <SearchField value={query} onChange={setQuery} />
            <select value={shownStyle || 'all'} onChange={(event) => setStyle(isDesignStyle(event.target.value) ? event.target.value : 'all')}
              aria-label={t('style')} className="rounded-lg border border-hairline bg-white px-2 text-xs">
              <option value="all">{t('allStyles')}</option>
              {DESIGN_STYLE_IDS.map((id) => <option key={id} value={id}>{styleText(`${id}.label`)}</option>)}
            </select>
          </div>
          {data && packs.length === 0 && <p className="text-xs text-ink-muted">{t('noTemplates')}</p>}
          <ul className="grid grid-cols-2 gap-2">
            {packs.map((pack) => {
              const selected = value === packReference(pack.id)
              return (
                <li key={pack.id}>
                  <button type="button" aria-pressed={selected} onClick={() => onChange(packReference(pack.id))} title={pack.title}
                    className={`relative block w-full overflow-hidden rounded-lg border-2 text-left transition-colors ${selected ? 'border-accent' : 'border-transparent hover:border-zinc-300'}`}>
                    <MediaImage src={pack.urls.cover} alt={pack.title} className="aspect-[4/5] w-full bg-zinc-100 object-cover" />
                    {selected && <Check size={16} aria-hidden="true" className="absolute top-1.5 right-1.5 rounded-full bg-accent p-0.5 text-white" />}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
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

const CHIP = 'inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-hairline bg-zinc-50 px-2 py-1 text-xs text-ink-muted'

/** A composer chip that opens an Acuan panel in a dialog: Mimo, and Buat on a narrow screen. */
/** `tour`, `summaryTour`: the data-tour of the chip and of its summary (Buat's "desain" and "desain-template" steps point at them on a phone, where the panel is behind the chip). */
export function AcuanChip({ label, summary, className = '', tour, summaryTour, children }: { label?: string; summary: string; className?: string; tour?: string; summaryTour?: string; children: ReactNode }) {
  const t = useTranslations('editor.acuan')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button data-tour={tour} type="button" onClick={() => { setOpen(true); dialogRef.current?.showModal() }} className={`${CHIP} hover:bg-zinc-100 ${className}`}>
        {label ?? t('chip')} <span data-tour={summaryTour} className="max-w-48 truncate font-medium text-ink">{summary}</span>
        <ChevronDown size={12} aria-hidden="true" className="shrink-0" />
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

/** Mimo's Acuan: the chip with one Acuan's name, opening AcuanPanel. */
export function ReferencePicker(props: PanelProps & { className?: string }) {
  const t = useTranslations('editor.acuan')
  const shown = shownOf(props.acuan.data, props.value)
  return (
    <AcuanChip summary={shown?.name ?? (props.acuan.data ? t('none') : '…')} className={props.className}>
      <AcuanPanel {...props} />
    </AcuanChip>
  )
}
