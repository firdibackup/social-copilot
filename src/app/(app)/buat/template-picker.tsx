'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronLeft, ChevronRight, LayoutTemplate, LoaderCircle, Plus, X } from 'lucide-react'
import { OFFERED_SETS, type TemplateSet } from '@/content/templates'
import { renderDesignCanvas } from '@/lib/design-browser'
import type { DesignDoc } from '@/lib/design-doc'
import { applyBrandColors, type BrandTint } from '@/lib/template-brand'
import { ownerText, type FillOwner } from '@/lib/template-fill'
import { isTemplateField, TEMPLATE_KINDS, type TemplateKind } from '@/lib/template-pick'
import { familyOf } from './layer-editor-canvas'
import { templateSlidesAction } from './template-actions'
import { previewImageUrl, setPreview, templateSlides } from './template-slides'

const family = familyOf as (name: string) => string

/** One page drawn with the slide renderer, as the slide will look. Pulses while loading; says so when it fails. */
export function TemplateThumb({ doc, index, width, bare = false }: { doc: DesignDoc; index: number; width: number; bare?: boolean }) {
  const t = useTranslations('editor.designEditor')
  const ref = useRef<HTMLCanvasElement>(null)
  const page = doc.pages[index]
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true
    void renderDesignCanvas(doc, index, family, width / page.width, previewImageUrl).then(image => {
      const target = ref.current
      if (!live || !target) return
      target.width = image.width
      target.height = image.height
      target.getContext('2d')?.drawImage(image, 0, 0)
      setState('ready')
    }).catch(() => { if (live) setState('failed') })
    return () => { live = false }
  }, [doc, index, page.width, width, attempt])
  return <span className="relative block">
    <canvas ref={ref} aria-hidden="true" style={{ aspectRatio: `${page.width} / ${page.height}` }}
      className={`block w-full bg-zinc-100 ${bare ? '' : 'rounded-lg ring-1 ring-hairline'} ${state === 'loading' ? 'animate-pulse' : ''}`} />
    {state === 'failed' && <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-lg bg-zinc-100 p-2 text-center text-[11px] text-ink-muted">
      {t('previewFailed')}
      <span role="button" tabIndex={0} onClick={event => { event.stopPropagation(); setState('loading'); setAttempt(value => value + 1) }}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); setState('loading'); setAttempt(value => value + 1) } }}
        className="font-semibold text-accent underline">{t('retry')}</span>
    </span>}
  </span>
}

/**
 * A set's pages filling the post's image before the post exists, run like the carousel will: arrows and dots as in
 * Instagram, a page every few seconds unless motion is reduced or the pointer rests on it, and × to drop the set.
 */
export function TemplateCover({ doc, name, onRemove }: { doc: DesignDoc; name: string; onRemove: () => void }) {
  const t = useTranslations('editor.design')
  const [shown, setShown] = useState(0)
  const [paused, setPaused] = useState(false)
  const total = doc.pages.length
  const index = shown % total
  useEffect(() => {
    if (paused || total < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = setInterval(() => setShown(value => (value + 1) % total), 3000)
    return () => clearInterval(timer)
  }, [paused, total])
  const go = (page: number) => { setShown((page + total) % total); setPaused(true) }
  return <div className="absolute inset-0 overflow-hidden" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}
    onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
    {/* Drawn at twice the post's width so the text stays sharp on a dense screen. */}
    <TemplateThumb doc={doc} index={index} width={680} bare />
    <span className="absolute top-3 left-3 max-w-[60%] truncate rounded-full bg-black/60 px-2 py-0.5 text-xs font-medium text-white">
      {t('coverLabel', { name, page: index + 1, total })}
    </span>
    <button type="button" aria-label={t('coverRemove', { name })} title={t('coverRemove', { name })} onClick={onRemove}
      className={`${ROUND_BUTTON} absolute top-2.5 right-2.5`}>
      <X size={16} aria-hidden="true" />
    </button>
    {total > 1 && <>
      {index > 0 && <button type="button" aria-label={t('coverPrevious')} onClick={() => go(index - 1)} className={`${ROUND_BUTTON} absolute top-1/2 left-2 -translate-y-1/2`}>
        <ChevronLeft size={18} aria-hidden="true" />
      </button>}
      {index < total - 1 && <button type="button" aria-label={t('coverNext')} onClick={() => go(index + 1)} className={`${ROUND_BUTTON} absolute top-1/2 right-2 -translate-y-1/2`}>
        <ChevronRight size={18} aria-hidden="true" />
      </button>}
      <span className="absolute inset-x-0 bottom-1 flex justify-center">
        {doc.pages.map((_, page) => (
          <button key={page} type="button" aria-label={t('previewPage', { page: page + 1, total })} aria-current={page === index}
            onClick={() => go(page)} className="flex size-6 items-center justify-center rounded-full">
            <span className={`size-1.5 rounded-full shadow-[0_0_2px_rgba(0,0,0,0.5)] ${page === index ? 'bg-white' : 'bg-white/50'}`} />
          </button>
        ))}
      </span>
    </>}
  </div>
}

const ROUND_BUTTON =
  'flex size-8 items-center justify-center rounded-full bg-white/95 text-ink shadow-[0_1px_3px_-1px_rgba(0,0,0,0.3)] transition-transform hover:scale-105'

/** "Sepak bola · Berita": the business a set is drawn for, when it names one in place of its field kind, and what it is for. */
export const kindNames = (set: TemplateSet, t: (kind: TemplateKind) => string, locale: 'id' | 'en') =>
  [...new Set([...(set.field ? [set.field[locale]] : []), ...set.kinds.filter(kind => !set.field || !isTemplateField(kind)).map(kind => t(kind))])].join(' · ')

/** The kinds of template as chips, Semua first. */
export function KindFilter({ value, onChange, disabled }: { value: TemplateKind | null; onChange: (kind: TemplateKind | null) => void; disabled: boolean }) {
  const t = useTranslations('editor.templates')
  return <div role="group" aria-label={t('kindsLabel')} className="flex flex-wrap gap-1.5">
    {[null, ...TEMPLATE_KINDS].map(kind => <button key={kind ?? 'semua'} type="button" aria-pressed={value === kind} disabled={disabled} onClick={() => onChange(kind)}
      className={`min-h-9 pointer-coarse:min-h-11 rounded-full border px-3 text-xs font-medium transition-colors disabled:opacity-60 ${
        value === kind ? 'border-accent bg-accent text-white' : 'border-hairline bg-white text-ink enabled:hover:bg-zinc-50'}`}>
      {kind ? t(`kinds.${kind}`) : t('kindsAll')}
    </button>)}
  </div>
}

/**
 * The template sets as cards; a set opens to its pages. Picking a page uses that page, "Pakai semua" every page.
 * `many` false offers single pages only (replacing one slide). `room` caps how many pages may be added at once.
 */
export function TemplateSets({ disabled, many, room, onUse, wide = false, brand = null }: {
  /** Previews in the account's colours, handle and name. */
  brand?: TemplateBrand | null
  disabled: boolean
  many: boolean
  room: number
  onUse: (set: TemplateSet, pages: number[]) => void
  /** More cards per row, for a dialog rather than the editor's side panel. */
  wide?: boolean
}) {
  const grid = wide ? 'grid-cols-2 sm:grid-cols-4 lg:grid-cols-5' : 'grid-cols-2'
  const t = useTranslations('editor.templates')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  const tk = useTranslations('editor.templates.kinds')
  const [open, setOpen] = useState<TemplateSet | null>(null)
  const [kind, setKind] = useState<TemplateKind | null>(null)
  if (open) {
    const preview = brandedPreview(open, brand)
    const all = open.doc.pages.map((_, index) => index)
    return <div className="min-w-0 space-y-3">
      <button type="button" onClick={() => setOpen(null)} className="-ml-1 inline-flex min-h-9 items-center gap-1 rounded-lg px-1 text-sm font-semibold text-ink hover:bg-zinc-100">
        <ChevronLeft size={16} aria-hidden="true" />{open.name[locale]}
      </button>
      <p className="text-xs leading-relaxed text-ink-muted">{open.description[locale]}</p>
      {many && <button type="button" disabled={disabled || all.length > room} onClick={() => onUse(open, all)}
        className="inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-white transition-colors hover:bg-accent-deep disabled:bg-zinc-200 disabled:text-ink-soft">
        <Plus size={16} aria-hidden="true" />{t('useAll', { count: all.length })}
      </button>}
      {many && all.length > room && <p className="text-[11px] text-ink-muted">{t('noRoom', { count: room })}</p>}
      <div className={`grid gap-3 ${grid}`}>
        {all.map(index => <button key={index} type="button" disabled={disabled || room < 1} onClick={() => onUse(open, [index])}
          className="group min-w-0 text-left disabled:cursor-not-allowed disabled:opacity-60">
          <span className="block rounded-lg transition-shadow group-hover:shadow-[0_0_0_2px_var(--color-accent)] group-focus-visible:shadow-[0_0_0_2px_var(--color-accent)]">
            <TemplateThumb doc={preview} index={index} width={200} />
          </span>
          <span className="mt-1 block truncate text-xs text-ink-muted">{t('page', { number: index + 1, name: open.doc.pages[index].name })}</span>
        </button>)}
      </div>
    </div>
  }
  return <div className="min-w-0 space-y-3">
    <KindFilter value={kind} onChange={setKind} disabled={disabled} />
    <div className={`grid gap-3 ${grid}`}>
      {OFFERED_SETS.filter(set => !kind || set.kinds.includes(kind)).map(set => <button key={set.slug} type="button" disabled={disabled} onClick={() => setOpen(set)}
        className="group min-w-0 text-left disabled:cursor-not-allowed disabled:opacity-60">
        <span className="block rounded-lg transition-shadow group-hover:shadow-[0_0_0_2px_var(--color-accent)] group-focus-visible:shadow-[0_0_0_2px_var(--color-accent)]">
          <TemplateThumb doc={brandedPreview(set, brand)} index={0} width={200} />
        </span>
        <span className="mt-1 block truncate text-xs font-medium text-ink">{set.name[locale]}</span>
        <span className="block truncate text-[11px] text-ink-muted">{kindNames(set, tk, locale)}</span>
        <span className="block text-[11px] text-ink-muted">{t('slides', { count: set.doc.pages.length })}</span>
      </button>)}
    </div>
  </div>
}

/**
 * "Mulai dari template" on a new post: the picked pages become a draft at once (with their sample photos), which
 * `onCreated` opens. `onError` shows a failure the caller words (a full storage, say) instead of the dialog.
 */
export function TemplateStart({ onCreated, onError, brand = null }: {
  onCreated: (postId: string, assetIds: string[]) => void
  onError: (text: string) => boolean
  brand?: TemplateBrand | null
}) {
  const t = useTranslations('editor.templates')
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function use(set: TemplateSet, pages: number[]) {
    setBusy(true)
    setError(null)
    try {
      const made = await templateSlides(brandedSet(set, brand), pages)
      if ('error' in made) { if (!onError(made.error)) setError(made.error); return }
      const form = new FormData()
      for (const item of made.slides) {
        form.append('full', item.full.blob, 'slide.jpg')
        form.append('background', item.background.blob, 'latar.jpg')
        form.append('doc', JSON.stringify(item.doc))
      }
      const result = await templateSlidesAction(form)
      if ('error' in result) { if (!onError(result.error)) setError(result.error); return }
      dialog.current?.close()
      onCreated(result.postId, result.assetIds)
    } catch {
      setError(t('failed'))
    } finally {
      setBusy(false)
    }
  }
  return <>
    <button type="button" onClick={() => { setError(null); dialog.current?.showModal() }}
      className="inline-flex items-center gap-1.5 rounded-lg border border-hairline bg-white px-3 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-zinc-50">
      <LayoutTemplate size={15} aria-hidden="true" />{t('start')}
    </button>
    <dialog ref={dialog} aria-labelledby="template-start-heading" onCancel={event => { if (busy) event.preventDefault() }}
      className="m-auto w-[min(60rem,calc(100%-2rem))] rounded-2xl p-0 text-left backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
      <div className="space-y-4 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="template-start-heading" className="text-lg font-semibold text-ink">{t('pickerTitle')}</h2>
            <p className="mt-1 text-sm text-ink-muted">{t('pickerHint')}</p>
          </div>
          <button type="button" onClick={() => dialog.current?.close()} disabled={busy} aria-label={t('close')}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink disabled:opacity-50">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {busy && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><LoaderCircle size={15} aria-hidden="true" className="animate-spin" />{t('busy')}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="max-h-[65vh] overflow-y-auto pr-1">
          <TemplateSets wide brand={brand} disabled={busy} many room={10} onUse={(set, pages) => void use(set, pages)} />
        </div>
      </div>
    </dialog>
  </>
}

/** The account a template is drawn for: the brand's colours (null keeps the set's own) and its handle and name. */
export interface TemplateBrand { tint: BrandTint | null; owner: FillOwner }

const brandKey = (brand: TemplateBrand | null) =>
  brand ? `${brand.tint ? `${brand.tint.utama}${brand.tint.aksen}` : ''}|${brand.owner.handle}|${brand.owner.brand}|${brand.owner.website ?? ''}` : ''
const branded = (doc: DesignDoc, slug: string, brand: TemplateBrand | null) =>
  brand ? ownerText(brand.tint ? applyBrandColors(doc, slug, brand.tint).doc : doc, brand.owner) : doc

/** Each set's preview in the brand's colours (contrast fixed) with its handle and name; made once per set and brand. */
const BRANDED = new Map<string, DesignDoc>()
export function brandedPreview(set: TemplateSet, brand: TemplateBrand | null): DesignDoc {
  if (!brand) return setPreview(set)
  const key = `${set.slug}|${brandKey(brand)}`
  const cached = BRANDED.get(key)
  if (cached) return cached
  const doc = branded(setPreview(set), set.slug, brand)
  BRANDED.set(key, doc)
  return doc
}

/** A set as the brand's own: its pages recoloured and its demo handle and name swapped, demo photos kept. */
export const brandedSet = (set: TemplateSet, brand: TemplateBrand | null): TemplateSet =>
  brand ? { ...set, slug: `${set.slug}:${brandKey(brand)}`, doc: branded(set.doc, set.slug, brand) } : set
