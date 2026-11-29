'use client'

import { useTranslations } from 'next-intl'
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MediaImage } from '@/components/media-image'
import { AddReferences, REFERENCES_CHANGED } from '@/app/(app)/(halaman)/brand/references-panel'
import { MAX_REFERENCES, type BrandReference, type ReferenceLabel } from '@/lib/brand-options'
import { AUTO_REFERENCE } from '@/lib/content-options'
import { DESIGN_STYLE_IDS, isDesignStyle, type DesignStyleId } from '@/lib/design-styles'
import { packReference, type TemplatePack } from '@/lib/template-options'

/** A pack as /api/content/references sends it (ShownPack): its slides' signed links. */
type Pack = TemplatePack & { urls: Record<'cover' | 'isi' | 'cta', string> }

interface AcuanData {
  groups: BrandReference[]
  packs: Pack[]
  /** The brand's design style, which the template list starts filtered to. */
  style: DesignStyleId
  /** The Acuan a new post starts with: an own Instagram carousel, else a pack of the style ('' for none). */
  starting: string
}

/** Signed URLs last an hour; what was loaded a minute ago is reused. */
const FRESH_MS = 60_000

async function fetchAcuan(): Promise<AcuanData> {
  const response = await fetch('/api/content/references', { cache: 'no-store' })
  if (!response.ok || response.redirected) throw new Error('references_unavailable')
  return response.json()
}

/**
 * The account's references and Carousely's template packs for the Acuan panel. A value still at AUTO_REFERENCE
 * becomes the starting Acuan once loaded, so the owner always sees which one the post follows.
 */
export function useAcuan(value: string, onChange: (value: string) => void, enabled = true) {
  const [data, setData] = useState<AcuanData | null>(null)
  const [error, setError] = useState(false)
  const loadedAt = useRef(0)
  const known = useRef<Set<string> | null>(null)
  const latest = useRef({ value, onChange })
  useEffect(() => {
    latest.current = { value, onChange }
  })

  // The request and what its answer does are apart, so the effect below only subscribes to a promise.
  const apply = useCallback((next: AcuanData) => {
    loadedAt.current = Date.now()
    // A group just added from the panel becomes the Acuan: it is what the owner meant to use.
    const added = known.current ? next.groups.find((group) => !known.current!.has(group.id)) : undefined
    known.current = new Set(next.groups.map((group) => group.id))
    setData(next)
    setError(false)
    if (added) latest.current.onChange(added.id)
    else if (latest.current.value === AUTO_REFERENCE) latest.current.onChange(next.starting)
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

export type Acuan = ReturnType<typeof useAcuan>

/** The slides of the chosen Acuan, Cover to CTA, with its name. */
function chosenOf(data: AcuanData | null, value: string): { name: string; slides: { url: string; role: ReferenceLabel }[] } | null {
  if (!data || !value || value === AUTO_REFERENCE) return null
  const group = data.groups.find((item) => item.id === value)
  if (group) return { name: group.sourceLabel || group.description, slides: group.images.map((image) => ({ url: image.url, role: image.label })) }
  const pack = data.packs.find((item) => packReference(item.id) === value)
  if (pack) return { name: pack.title, slides: (['cover', 'isi', 'cta'] as const).map((role) => ({ url: pack.urls[role], role })) }
  return null
}

interface PanelProps {
  acuan: Acuan
  value: string
  onChange: (value: string) => void
  instagramUsername: string | null
  /** Credits one AI batch of grid tiles costs, shown when a grid is cut. */
  labelCredits: number
}

/**
 * The Acuan of a new post: the one design (cover, inner slides and CTA) its slides follow. The owner picks one of
 * their references or a Carousely template pack, adds a reference from an upload, a grid, their own Instagram or
 * another account, or goes without.
 */
export function AcuanPanel({ acuan, value, onChange, instagramUsername, labelCredits }: PanelProps) {
  const t = useTranslations('editor.acuan')
  const roleText = useTranslations('editor.referenceRoles')
  const styleText = useTranslations('common.design.styles')
  const { data, error, loading, retry } = acuan
  const [picked, setTab] = useState<'mine' | 'templates' | null>(null)
  // Without references of their own, the owner starts on the templates.
  const tab = picked ?? (data && data.groups.length === 0 ? 'templates' : 'mine')
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const [style, setStyle] = useState<DesignStyleId | 'all' | ''>('')
  const shownStyle = style === 'all' ? '' : style || data?.style || ''
  const chosen = chosenOf(data, value)
  const packs = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    return (data?.packs ?? []).filter((pack) =>
      (!shownStyle || pack.style === shownStyle) && words.every((word) => pack.title.toLowerCase().includes(word)),
    )
  }, [data, query, shownStyle])
  const permalinks = useMemo(() => new Set((data?.groups ?? []).map((group) => group.permalink).filter(Boolean)), [data])

  return (
    <div className="space-y-4 text-sm">
      <div className="pr-8">
        <h2 className="font-semibold text-ink">{t('title')}</h2>
        <p className="mt-0.5 text-xs text-ink-muted">{t('hint')}</p>
      </div>

      <div className="rounded-xl border border-hairline bg-white p-3" aria-live="polite">
        {chosen ? (
          <>
            <p className="truncate text-xs font-medium text-ink">{chosen.name}</p>
            <div className="mt-2 flex gap-1.5 overflow-x-auto [scrollbar-width:thin]">
              {chosen.slides.map((slide, index) => (
                <span key={`${slide.url}-${index}`} className="relative shrink-0">
                  <MediaImage src={slide.url} className="h-24 w-[4.8rem] rounded-md bg-zinc-100 object-cover" />
                  <span className="absolute top-1 left-1 rounded bg-zinc-900/80 px-1 py-0.5 text-[10px] font-medium text-white">{roleText(slide.role)}</span>
                </span>
              ))}
            </div>
          </>
        ) : (
          <p className="text-xs text-ink-muted">{loading && !data ? t('loading') : t('none')}</p>
        )}
        {chosen && (
          <button type="button" onClick={() => onChange('')} className="mt-2 text-xs text-ink-muted underline underline-offset-2 hover:text-ink">
            {t('without')}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-700">
          {t('failed')}{' '}
          <button type="button" onClick={retry} className="underline">{t('retry')}</button>
        </p>
      )}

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
              <Option selected={value === group.id} onClick={() => onChange(group.id)} label={group.sourceLabel || group.description}
                detail={t('slides', { count: group.images.length })} urls={group.images.slice(0, 3).map((image) => image.url)} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="space-y-2">
          <div className="flex gap-2">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">{t('search')}</span>
              <Search size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-soft" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('search')}
                className="w-full rounded-lg border border-hairline bg-white py-1.5 pr-2 pl-8 text-xs focus:border-accent focus:outline-none" />
            </label>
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
                    <span className="absolute right-1 bottom-1 flex gap-1">
                      <MediaImage src={pack.urls.isi} className="h-10 w-8 rounded border border-white bg-zinc-100 object-cover" />
                      <MediaImage src={pack.urls.cta} className="h-10 w-8 rounded border border-white bg-zinc-100 object-cover" />
                    </span>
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

function Option({ selected, onClick, label, detail, urls }: { selected: boolean; onClick: () => void; label: string; detail: string; urls: string[] }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-lg border-2 p-2 text-left transition-colors ${selected ? 'border-accent bg-accent-soft/40' : 'border-hairline hover:bg-zinc-50'}`}>
      <span className="flex shrink-0 gap-1">
        {urls.map((url) => <MediaImage key={url} src={url} className="h-12 w-10 rounded bg-zinc-100 object-cover" />)}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-xs font-medium text-ink">{label}</span>
        <span className="block text-[11px] text-ink-muted">{detail}</span>
      </span>
    </button>
  )
}

const CHIP = 'inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-zinc-50 px-2 py-1 text-xs text-ink-muted'

/** The Acuan as a composer chip that opens the panel in a dialog: Mimo, and Buat on a narrow screen. */
export function ReferencePicker({ acuan, value, onChange, instagramUsername, labelCredits, className = '' }: PanelProps & { className?: string }) {
  const t = useTranslations('editor.acuan')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const chosen = chosenOf(acuan.data, value)
  return (
    <>
      <button type="button" onClick={() => { setOpen(true); dialogRef.current?.showModal() }} className={`${CHIP} hover:bg-zinc-100 ${className}`}>
        {t('chip')} <span className="max-w-48 truncate font-medium text-ink">{chosen?.name ?? (acuan.data ? t('none') : '…')}</span>
        <ChevronDown size={12} aria-hidden="true" />
      </button>
      <dialog ref={dialogRef} onClose={() => setOpen(false)} aria-label={t('title')}
        className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
        <div className="relative max-h-[85vh] overflow-y-auto p-5 [scrollbar-width:thin]">
          <button type="button" onClick={() => dialogRef.current?.close()} aria-label={t('close')}
            className="absolute top-3 right-3 rounded-full p-1.5 text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
            <X size={18} aria-hidden="true" />
          </button>
          {open && <AcuanPanel acuan={acuan} value={value} onChange={onChange} instagramUsername={instagramUsername} labelCredits={labelCredits} />}
        </div>
      </dialog>
    </>
  )
}
