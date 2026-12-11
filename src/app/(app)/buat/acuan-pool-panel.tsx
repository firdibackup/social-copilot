'use client'

import { useTranslations } from 'next-intl'
import { Check, LayoutGrid, Plus, X } from 'lucide-react'
import { useCallback, useMemo, useRef, useState } from 'react'
import { InstagramIcon } from '@/components/instagram-icon'
import { AddReferences } from '@/app/(app)/(halaman)/brand/references-panel'
import { livePool, nextReference, OWN_INSTAGRAM, POOL_MODES, isPoolMode, poolMode, startingPool, type PoolMode, type PoolSource } from '@/lib/acuan-pool'
import { MAX_REFERENCES } from '@/lib/brand-options'
import { DESIGN_STYLE_IDS, type DesignStyleId } from '@/lib/design-styles'
import { packReference } from '@/lib/template-options'
import { GroupOption, LoadError, SearchField, SlideStrip, shownOf, useAcuanData, usePackFilter, type AcuanData, type Pack } from './reference-picker'

interface Saved {
  pool: string[]
  /** The mode the owner picked; null follows the pool's size (see poolMode). */
  mode: PoolMode | null
  /** Posts made in Bergiliran, so the next one takes the next entry. */
  turn: number
}

const storageKey = (scope: string) => `carousely:acuan:${scope}`

function readSaved(scope: string): Saved | null {
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey(scope)) ?? 'null')
    if (!value || !Array.isArray(value.pool)) return null
    // Before version 2 every pool stored 'acak' whether or not the owner picked it: those follow the pool's size now.
    const mode = value.version === 2 && isPoolMode(value.mode) ? value.mode : null
    return { pool: value.pool.filter((entry: unknown): entry is string => typeof entry === 'string'), mode, turn: Number(value.turn) || 0 }
  } catch {
    return null
  }
}

function writeSaved(scope: string, saved: Saved) {
  try {
    window.localStorage.setItem(storageKey(scope), JSON.stringify({ ...saved, version: 2 }))
  } catch {
    // Storage blocked: the pool lasts until the page closes.
  }
}

const sourceOf = (data: AcuanData): PoolSource => ({
  ownCarousels: data.groups.filter((group) => group.source === 'instagram' && group.images.length > 1).map((group) => group.id),
  groups: data.groups.map((group) => group.id),
  packs: data.packs.map((pack) => packReference(pack.id)),
})

/**
 * Buat's Acuan pool, kept per account in the browser: what new posts may follow and how each picks one. A new
 * account starts from its own carousels and the showcase pack; a reference added from the panel joins the pool.
 */
export function useAcuanPool(scope: string, enabled: boolean) {
  const [saved, setSaved] = useState<Saved | null>(null)
  const latest = useRef<Saved | null>(null)
  const update = useCallback((next: Saved) => {
    latest.current = next
    setSaved(next)
    writeSaved(scope, next)
  }, [scope])

  const acuan = useAcuanData(enabled, (data, added) => {
    const current = latest.current ?? readSaved(scope) ?? { pool: startingPool(sourceOf(data), data.chosen, data.starting), mode: null, turn: 0 }
    const pool = added ? (current.mode === 'satu' ? [added] : [...current.pool, added]) : current.pool
    update({ ...current, pool })
  })

  const source = useMemo(() => (acuan.data ? sourceOf(acuan.data) : null), [acuan.data])
  const pool = saved && source ? livePool(saved.pool, source) : []
  const mode = poolMode(saved?.mode ?? null, pool.length)

  return {
    acuan,
    pool,
    mode,
    /** Whether the owner picked the mode, rather than it following the pool's size. */
    modePicked: saved?.mode != null,
    /** Adds an entry, or takes it out; in a Satu saja the owner picked it replaces the pool. */
    toggle(entry: string) {
      if (!saved) return
      const has = pool.includes(entry)
      update({ ...saved, pool: has ? pool.filter((item) => item !== entry) : saved.mode === 'satu' ? [entry] : [...pool, entry] })
    },
    /** The template packs picked in the gallery, in place of the pool's packs. */
    setPacks(packs: string[]) {
      if (!saved) return
      const kept = pool.filter((entry) => !entry.startsWith('pack:'))
      update({ ...saved, pool: saved.mode === 'satu' ? [packs[0] ?? kept[0]].filter(Boolean) : [...kept, ...packs] })
    },
    setMode(next: PoolMode) {
      if (!saved) return
      update({ ...saved, mode: next, pool: next === 'satu' ? pool.slice(0, 1) : pool })
    },
    /**
     * The Acuan of the post being sent: undefined while the panel has not loaded (the server then picks the starting
     * Acuan), '' for none.
     */
    next(): string | undefined {
      if (!saved || !source) return undefined
      const reference = nextReference(saved.pool, mode, source, saved.turn, Math.random)
      if (mode === 'giliran') update({ ...saved, turn: saved.turn + 1 })
      return reference
    },
  }
}

export type AcuanPool = ReturnType<typeof useAcuanPool>

interface PoolPanelProps {
  pool: AcuanPool
  instagramUsername: string | null
  labelCredits: number
}

/** The chip's summary: one entry's name, or how many and how they are used. */
export function usePoolSummary(pool: AcuanPool): string {
  const t = useTranslations('editor.acuan')
  if (!pool.acuan.data) return '…'
  if (pool.pool.length === 0) return t('none')
  if (pool.pool.length === 1) return pool.pool[0] === OWN_INSTAGRAM ? t('instagram') : shownOf(pool.acuan.data, pool.pool[0])?.name ?? ''
  return t('summary', { count: pool.pool.length, mode: t(`modes.${pool.mode}`) })
}

/**
 * Buat's Acuan (option A of the design): the entries new posts follow, each post one entry, so its cover, inner
 * slides and CTA stay one design; how each post picks one; and the ways to add one, Carousely's gallery included.
 */
export function AcuanPoolPanel({ pool, instagramUsername, labelCredits }: PoolPanelProps) {
  const t = useTranslations('editor.acuan')
  const { data, error, loading, retry } = pool.acuan
  const galleryRef = useRef<HTMLDialogElement>(null)
  const [galleryOpen, setGalleryOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [showMine, setShowMine] = useState(false)
  const ownCarousels = data?.groups.filter((group) => group.source === 'instagram' && group.images.length > 1).length ?? 0
  const permalinks = useMemo(() => new Set((data?.groups ?? []).map((group) => group.permalink).filter(Boolean)), [data])

  return (
    <div data-tour="acuan" className="space-y-4 text-sm">
      <div className="pr-8">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold text-ink">{t('title')}</h2>
          {pool.pool.length > 0 && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent">{t('selected', { count: pool.pool.length })}</span>}
        </div>
        <p className="mt-0.5 text-xs text-ink-muted">{t('hint')}</p>
      </div>

      {error && <LoadError retry={retry} />}

      <section aria-label={t('used')} className="space-y-2">
        <p className="text-[11px] font-semibold tracking-wide text-ink-soft uppercase">{t('used')}</p>
        {loading && <p className="text-xs text-ink-muted">{t('loading')}</p>}
        {data && pool.pool.length === 0 && <p className="rounded-xl border border-dashed border-zinc-300 p-3 text-xs text-ink-muted">{t('none')}</p>}
        {data && pool.pool.map((entry) => (
          <PoolEntry key={entry} entry={entry} data={data} ownCarousels={ownCarousels} instagramUsername={instagramUsername} onRemove={() => pool.toggle(entry)} />
        ))}
      </section>

      {pool.pool.length > 1 || pool.modePicked ? (
        <div data-tour="acuan-cara" role="radiogroup" aria-label={t('modeLabel')} className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1">
          {POOL_MODES.map((key) => (
            <button key={key} type="button" role="radio" aria-checked={pool.mode === key} onClick={() => pool.setMode(key)}
              className={`rounded-md px-1 py-1.5 text-xs font-medium transition-colors ${pool.mode === key ? 'bg-white text-ink shadow-sm' : 'text-ink-muted hover:text-ink'}`}>
              {t(`modes.${key}`)}
            </button>
          ))}
        </div>
      ) : null}

      <section aria-label={t('add')} className="space-y-2">
        <p className="text-[11px] font-semibold tracking-wide text-ink-soft uppercase">{t('add')}</p>
        {ownCarousels > 0 && !pool.pool.includes(OWN_INSTAGRAM) && (
          <button type="button" onClick={() => pool.toggle(OWN_INSTAGRAM)}
            className="flex w-full items-center gap-2 rounded-xl border border-hairline bg-white p-2.5 text-left text-xs transition-colors hover:bg-zinc-50">
            <InstagramIcon width={16} height={16} aria-hidden="true" />
            <span><span className="block font-medium text-ink">{t('instagram')}</span><span className="text-ink-muted">{t('instagramHint', { count: ownCarousels })}</span></span>
          </button>
        )}
        <button data-tour="acuan-tambah" type="button" onClick={() => setAdding(!adding)} aria-expanded={adding} disabled={!data}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-300 px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-zinc-50 disabled:opacity-50">
          <Plus size={14} aria-hidden="true" />
          {t('addOwn')}
        </button>
        {adding && data && (
          <AddReferences room={MAX_REFERENCES - data.groups.length} permalinks={permalinks} instagramUsername={instagramUsername} labelCredits={labelCredits} />
        )}
        <button data-tour="acuan-galeri" type="button" disabled={!data} onClick={() => { setGalleryOpen(true); galleryRef.current?.showModal() }}
          className="flex w-full items-center gap-3 rounded-xl bg-ink p-3 text-left text-white transition-colors hover:bg-zinc-800 disabled:opacity-50">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent"><LayoutGrid size={16} aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold">{t('gallery')}</span>
            {data && <span className="block text-[11px] text-zinc-300">{t('galleryHint', { count: data.packs.length })}</span>}
          </span>
        </button>
      </section>

      {data && data.groups.length > 0 && (
        <section className="space-y-2">
          <button type="button" onClick={() => setShowMine(!showMine)} aria-expanded={showMine} className="text-xs font-medium text-ink underline-offset-2 hover:underline">
            {t('mine', { count: data.groups.length })}
          </button>
          {showMine && (
            <ul className="space-y-2">
              {data.groups.map((group) => (
                <li key={group.id}>
                  <GroupOption selected={pool.pool.includes(group.id)} onClick={() => pool.toggle(group.id)} group={group} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <dialog ref={galleryRef} onClose={() => setGalleryOpen(false)} aria-label={t('gallery')}
        className="m-auto h-[min(56rem,calc(100%-2rem))] w-[min(80rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
        {galleryOpen && data && (
          <TemplateGallery packs={data.packs} style={data.style} single={pool.modePicked && pool.mode === 'satu'}
            initial={pool.pool.filter((entry) => entry.startsWith('pack:'))}
            onDone={(packs) => { if (packs) pool.setPacks(packs); galleryRef.current?.close() }} />
        )}
      </dialog>
    </div>
  )
}

function PoolEntry({ entry, data, ownCarousels, instagramUsername, onRemove }: {
  entry: string; data: AcuanData; ownCarousels: number; instagramUsername: string | null; onRemove: () => void
}) {
  const t = useTranslations('editor.acuan')
  const styleText = useTranslations('common.design.styles')
  const pack = data.packs.find((item) => packReference(item.id) === entry)
  const shown = shownOf(data, entry)
  return (
    <div className="relative rounded-xl border-2 border-accent bg-white p-2">
      <button type="button" onClick={onRemove} aria-label={t('remove')}
        className="absolute top-1.5 right-1.5 z-10 rounded-full bg-white/90 p-1 text-ink-muted shadow-sm transition-colors hover:text-ink">
        <X size={12} aria-hidden="true" />
      </button>
      {entry === OWN_INSTAGRAM ? (
        <div className="flex items-center gap-2.5 pr-6">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full border-2 border-accent text-accent"><InstagramIcon width={16} height={16} aria-hidden="true" /></span>
          <span className="min-w-0 text-xs">
            <span className="block truncate font-medium text-ink">{instagramUsername ? `${t('instagram')} · @${instagramUsername}` : t('instagram')}</span>
            <span className="text-ink-muted">{t('instagramHint', { count: ownCarousels })}</span>
          </span>
        </div>
      ) : shown ? (
        <>
          <SlideStrip slides={shown.slides} />
          <p className="mt-1.5 truncate pr-4 text-[11px] font-medium text-ink">
            {pack ? `${styleText(`${pack.style}.label`)} · ${pack.title}` : shown.name}
          </p>
        </>
      ) : null}
    </div>
  )
}

/**
 * Carousely's template gallery, full screen: every pack (cover, inner slide and CTA of one design), searchable in
 * Indonesian and by style. Several can join the pool; in Satu saja one replaces it.
 */
export function TemplateGallery({ packs, style, single, initial, onDone }: {
  packs: Pack[]; style: DesignStyleId; single: boolean; initial: string[]; onDone: (packs: string[] | null) => void
}) {
  const t = useTranslations('editor.acuan')
  const styleText = useTranslations('common.design.styles')
  const [query, setQuery] = useState('')
  const [shownStyle, setStyle] = useState<DesignStyleId | ''>(style)
  const [picked, setPicked] = useState<string[]>(initial)
  const shown = usePackFilter(packs, query, shownStyle)
  // A search looks in one style only while a style is picked: say how many packs of the other styles match.
  const everywhere = usePackFilter(packs, query, '')
  const elsewhere = query.trim() && shownStyle ? everywhere.length - shown.length : 0
  const counts = useMemo(() => Object.fromEntries(DESIGN_STYLE_IDS.map((id) => [id, packs.filter((pack) => pack.style === id).length])), [packs])

  function toggle(reference: string) {
    if (single) onDone([reference])
    else setPicked((current) => (current.includes(reference) ? current.filter((item) => item !== reference) : [...current, reference]))
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-5 pt-5 pb-4">
        <div>
          <p className="text-xs text-ink-muted">{t('title')}</p>
          <h2 className="text-xl font-semibold text-ink">{t('gallery')}</h2>
        </div>
        <div className="flex items-center gap-2">
          {!single && (
            <button type="button" onClick={() => onDone(picked)} className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:opacity-90">
              {t('usePacks', { count: picked.length })}
            </button>
          )}
          <button type="button" onClick={() => onDone(null)} aria-label={t('close')} className="rounded-full p-2 text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2">
          <div className="w-full sm:w-80"><SearchField value={query} onChange={setQuery} large /></div>
          <StyleChip active={shownStyle === ''} onClick={() => setStyle('')} label={t('allStyles')} count={packs.length} />
          {DESIGN_STYLE_IDS.map((id) => (
            <StyleChip key={id} active={shownStyle === id} onClick={() => setStyle(id)} label={styleText(`${id}.label`)} count={counts[id]} />
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-5 [scrollbar-width:thin]">
        {shown.length === 0 && <p className="text-sm text-ink-muted">{t('noTemplates')}</p>}
        {elsewhere > 0 && (
          <button type="button" onClick={() => setStyle('')}
            className="mb-4 rounded-full border border-accent/40 bg-accent-soft/50 px-3 py-1.5 text-xs font-medium text-accent transition-colors hover:border-accent">
            {t('searchAllStyles', { count: elsewhere })}
          </button>
        )}
        {/* One column of minmax(0, 1fr) on a phone: an auto column grew to a title's full width and cut the card off. */}
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((pack) => {
            const reference = packReference(pack.id)
            const selected = picked.includes(reference)
            return (
              <li key={pack.id}>
                <button type="button" aria-pressed={selected} onClick={() => toggle(reference)} title={pack.title}
                  className={`relative block w-full rounded-xl border-2 bg-white p-2 text-left transition-colors ${selected ? 'border-accent' : 'border-hairline hover:border-zinc-300'}`}>
                  <SlideStrip slides={(['cover', 'isi', 'cta'] as const).map((role) => ({ url: pack.urls[role], role }))} />
                  <span className="mt-1.5 block truncate text-xs font-medium text-ink">{styleText(`${pack.style}.label`)} · {pack.title}</span>
                  {selected && <Check size={18} aria-hidden="true" className="absolute -top-2 -right-2 rounded-full bg-accent p-0.5 text-white" />}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

function StyleChip({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${active ? 'border-accent bg-accent-soft/50 text-accent' : 'border-hairline text-ink-muted hover:border-zinc-300'}`}>
      {label} <span className="opacity-70">{count}</span>
    </button>
  )
}

