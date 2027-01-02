'use client'

import { useTranslations } from 'next-intl'
import { Check, LayoutGrid, Plus, X } from 'lucide-react'
import { MediaImage } from '@/components/media-image'
import { InstagramIcon } from '@/components/platform-icons'
import { useCallback, useMemo, useRef, useState } from 'react'
import { AddReferences } from '@/app/(app)/(halaman)/brand/references-panel'
import { isOldStartingPool, livePool, nextReference, OWN_INSTAGRAM, POOL_MODES, POOL_VERSION, isPoolMode, poolMode, startingPool, type PoolMode, type PoolSource } from '@/lib/acuan-pool'
import { MAX_REFERENCES } from '@/lib/brand-options'
import { DESIGN_STYLE_IDS, type DesignStyleId } from '@/lib/design-styles'
import { packReference } from '@/lib/template-options'
import type { BrandExamples } from './design-picker'
import { GroupOption, LoadError, SearchField, SelectMark, SlideStrip, shownOf, useAcuanData, usePackFilter, type AcuanData, type Pack } from './reference-picker'
import type { BrandReference } from '@/lib/brand-options'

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
    const version = Number(value.version) || 1
    // Before version 2 every pool stored 'acak' whether or not the owner picked it: those follow the pool's size now.
    const mode = version >= 2 && isPoolMode(value.mode) ? value.mode : null
    const pool = value.pool.filter((entry: unknown): entry is string => typeof entry === 'string')
    if (isOldStartingPool(pool, version, mode !== null)) return null
    return { pool, mode, turn: Number(value.turn) || 0 }
  } catch {
    return null
  }
}

function writeSaved(scope: string, saved: Saved) {
  try {
    window.localStorage.setItem(storageKey(scope), JSON.stringify({ ...saved, version: POOL_VERSION }))
  } catch {
    // Storage blocked: the pool lasts until the page closes.
  }
}

/** The account's own carousels: together they are one entry, Instagram-mu (OWN_INSTAGRAM). */
const isOwnCarousel = (group: BrandReference) => group.source === 'instagram' && group.images.length > 1

const sourceOf = (data: AcuanData): PoolSource => ({
  ownCarousels: data.groups.filter(isOwnCarousel).map((group) => group.id),
  groups: data.groups.map((group) => group.id),
  packs: data.packs.map((pack) => packReference(pack.id)),
})

/**
 * Buat's Acuan pool, kept per account in the browser: what new posts may follow and how each picks one. A new
 * account starts from its own carousels (else none: the Carousely pola); a reference added from the panel joins it.
 * `onPicked` hears of every change the owner makes to it.
 */
export function useAcuanPool(scope: string, enabled: boolean, onPicked?: () => void) {
  const [saved, setSaved] = useState<Saved | null>(null)
  const latest = useRef<Saved | null>(null)
  const update = useCallback((next: Saved) => {
    latest.current = next
    setSaved(next)
    writeSaved(scope, next)
  }, [scope])

  const acuan = useAcuanData(enabled, (data, added) => {
    const current = latest.current ?? readSaved(scope) ?? { pool: startingPool(sourceOf(data)), mode: null, turn: 0 }
    const pool = added ? (current.mode === 'satu' ? [added] : [...current.pool, added]) : current.pool
    update({ ...current, pool })
    if (added) onPicked?.()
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
      onPicked?.()
    },
    /** The template packs picked in the gallery, in place of the pool's packs. */
    setPacks(packs: string[]) {
      if (!saved) return
      const kept = pool.filter((entry) => !entry.startsWith('pack:'))
      update({ ...saved, pool: saved.mode === 'satu' ? [packs[0] ?? kept[0]].filter(Boolean) : [...kept, ...packs] })
      onPicked?.()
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
    /** `next()` for `count` posts sent at once (Mimo's bulk plan): Bergiliran moves one turn per post. */
    nextMany(count: number): (string | undefined)[] {
      if (!saved || !source) return Array.from({ length: count }, () => undefined)
      const references = Array.from({ length: count }, (_, index) => nextReference(saved.pool, mode, source, saved.turn + index, Math.random))
      if (mode === 'giliran') update({ ...saved, turn: saved.turn + count })
      return references
    },
  }
}

export type AcuanPool = ReturnType<typeof useAcuanPool>

interface PoolPanelProps {
  pool: AcuanPool
  instagramUsername: string | null
  labelCredits: number
}

/** A picture of what the pool follows, its first entry's cover; null without one. */
export function poolCover(pool: AcuanPool): string | null {
  const { data } = pool.acuan
  const first = pool.pool[0]
  const slides = first === OWN_INSTAGRAM ? data?.groups.find(isOwnCarousel)?.images : shownOf(data, first ?? '')?.slides
  return slides?.[0]?.url ?? null
}

/** The brand's own examples as the design picker shows them: how many, whether a carousel follows them, and their cover. */
export function brandExamples(pool: AcuanPool): BrandExamples {
  const { data, error, retry } = pool.acuan
  const own = data?.groups.filter(isOwnCarousel).length ?? 0
  const picked = pool.pool.length > 0
  return {
    state: !data ? (error ? 'failed' : 'loading') : picked || data.groups.length > 0 ? 'has' : 'empty',
    count: picked ? pool.pool.reduce((sum, entry) => sum + (entry === OWN_INSTAGRAM ? own : 1), 0) : data?.groups.length ?? 0,
    picked,
    cover: poolCover(pool) ?? data?.groups[0]?.images[0]?.url ?? null,
    retry,
  }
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
  const ownCarousels = useMemo(() => data?.groups.filter(isOwnCarousel) ?? [], [data])
  // Uploads, grid cuts, other accounts and single photos: each is its own card, picked or not.
  const otherGroups = useMemo(() => data?.groups.filter((group) => !isOwnCarousel(group)) ?? [], [data])
  const packsInPool = pool.pool.filter((entry) => entry.startsWith('pack:'))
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

      {/* Every reference the owner has stays on show, picked or not: a tap uses it or leaves it out, nothing vanishes. */}
      <section aria-label={t('used')} className="space-y-2">
        <p className="text-[11px] font-semibold tracking-wide text-ink-soft uppercase">{t('used')}</p>
        {loading && <p className="text-xs text-ink-muted">{t('loading')}</p>}
        {data && ownCarousels.length > 0 && (
          <InstagramCard carousels={ownCarousels} username={instagramUsername} selected={pool.pool.includes(OWN_INSTAGRAM)} onToggle={() => pool.toggle(OWN_INSTAGRAM)} />
        )}
        {data && otherGroups.map((group) => (
          <GroupOption key={group.id} selected={pool.pool.includes(group.id)} onClick={() => pool.toggle(group.id)} group={group} />
        ))}
        {data && packsInPool.map((entry) => <PackEntry key={entry} entry={entry} data={data} onRemove={() => pool.toggle(entry)} />)}
        {data && pool.pool.length === 0 && <p className="rounded-xl border border-dashed border-zinc-300 p-3 text-xs text-ink-muted">{t('none')}</p>}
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
        <button data-tour="acuan-tambah" type="button" onClick={() => setAdding(!adding)} aria-expanded={adding} disabled={!data}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-zinc-300 px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-zinc-50 disabled:opacity-50">
          <Plus size={14} aria-hidden="true" />
          {t('addOwn')}
        </button>
        {/* The account's own posts come in through the Instagram-mu card, so only other sources are offered here. */}
        {adding && data && (
          <AddReferences room={MAX_REFERENCES - data.groups.length} permalinks={permalinks} instagramUsername={null} labelCredits={labelCredits} />
        )}
        {data?.packs.length !== 0 && <button data-tour="acuan-galeri" type="button" disabled={!data} onClick={() => { setGalleryOpen(true); galleryRef.current?.showModal() }}
          className="flex w-full items-center gap-3 rounded-xl bg-ink p-3 text-left text-white transition-colors hover:bg-zinc-800 disabled:opacity-50">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent"><LayoutGrid size={16} aria-hidden="true" /></span>
          <span className="min-w-0">
            <span className="block text-xs font-semibold">{t('gallery')}</span>
            {data && <span className="block text-[11px] text-zinc-300">{t('galleryHint', { count: data.packs.length })}</span>}
          </span>
        </button>}
      </section>

      <dialog ref={galleryRef} onClose={() => setGalleryOpen(false)} aria-label={t('gallery')}
        className="m-auto h-[min(56rem,calc(100%-2rem))] w-[min(80rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
        {galleryOpen && data && (
          <TemplateGallery packs={data.packs} style={data.style} single={pool.modePicked && pool.mode === 'satu'}
            initial={packsInPool}
            onDone={(packs) => { if (packs) pool.setPacks(packs); galleryRef.current?.close() }} />
        )}
      </dialog>
    </div>
  )
}

/**
 * The account's own Instagram carousels as one card, with the designs Carousely took from them. A tap uses them or
 * leaves them out; the card stays either way, so the owner can always bring it back.
 */
function InstagramCard({ carousels, username, selected, onToggle }: {
  carousels: BrandReference[]; username: string | null; selected: boolean; onToggle: () => void
}) {
  const t = useTranslations('editor.acuan')
  // One carousel: its slides. Several: each one's cover.
  const images = carousels.length === 1 ? carousels[0].images : carousels.map((group) => group.images[0])
  const shown = images.slice(0, 4)
  const more = images.length - shown.length
  return (
    <button data-tour="acuan-instagram" type="button" aria-pressed={selected} onClick={onToggle}
      className={`w-full rounded-xl border-2 p-2.5 text-left transition-colors ${selected ? 'border-accent bg-white' : 'border-hairline bg-white hover:bg-zinc-50'}`}>
      <span className="flex items-center gap-2.5">
        <span className={`flex size-9 shrink-0 items-center justify-center rounded-full border-2 ${selected ? 'border-accent text-accent' : 'border-zinc-300 text-ink-muted'}`}>
          <InstagramIcon size={16} />
        </span>
        <span className="min-w-0 flex-1 text-xs">
          <span className="block font-medium text-ink">{t('instagram')}</span>
          <span className="block break-words text-ink-muted">{username ? `@${username} · ` : ''}{t('instagramRead', { count: carousels.length })}</span>
        </span>
        <SelectMark selected={selected} />
      </span>
      <span className={`mt-2 grid grid-cols-4 gap-1 transition-opacity ${selected ? '' : 'opacity-60'}`}>
        {shown.map((image, index) => (
          <span key={image.id} className="relative">
            <MediaImage src={image.url} className="aspect-[4/5] w-full rounded-md bg-zinc-100 object-cover" />
            {more > 0 && index === shown.length - 1 && (
              <span className="absolute inset-0 flex items-center justify-center rounded-md bg-black/45 text-[11px] font-semibold text-white">+{more}</span>
            )}
          </span>
        ))}
      </span>
    </button>
  )
}

/** A template pack from the gallery in the pool; leaving it out returns it to the gallery. */
function PackEntry({ entry, data, onRemove }: { entry: string; data: AcuanData; onRemove: () => void }) {
  const t = useTranslations('editor.acuan')
  const styleText = useTranslations('common.design.styles')
  const pack = data.packs.find((item) => packReference(item.id) === entry)
  const shown = shownOf(data, entry)
  if (!shown) return null
  return (
    <div className="relative rounded-xl border-2 border-accent bg-white p-2">
      <button type="button" onClick={onRemove} aria-label={t('remove')}
        className="absolute top-1.5 right-1.5 z-10 rounded-full bg-white/90 p-1 text-ink-muted shadow-sm transition-colors hover:text-ink">
        <X size={12} aria-hidden="true" />
      </button>
      <SlideStrip slides={shown.slides} />
      <p className="mt-1.5 truncate pr-4 text-[11px] font-medium text-ink">
        {pack ? `${styleText(`${pack.style}.label`)} · ${pack.title}` : shown.name}
      </p>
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

