'use client'

import { Check, ChevronLeft, ChevronRight, ImagePlus, Sparkles, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CoverPreview } from '@/components/design-style-picker'
import { MediaImage } from '@/components/media-image'
import { OFFERED_SETS, templateSet, type TemplateSet } from '@/content/templates'
import { packReference } from '@/lib/content-basics'
import { DESIGN_STYLE_IDS, DESIGN_STYLES, isDesignStyle, type DesignStyleId } from '@/lib/design-styles'
import type { BrandTint } from '@/lib/template-brand'
import { AUTO_STYLE, AUTO_TEMPLATE, DesignColors, kindPatch, type AiStyle, type DesignChoice, type DesignMode } from './design-panel'
import { DesignTabs, DifferenceButton, type DesignCosts, type DesignTabsState } from './design-tabs'
import { brandedPreview, KindFilter, kindNames, TemplateThumb, type TemplateBrand } from './template-picker'

/** The sets the row shows: six that look nothing alike. */
const ROW_SETS = ['kartu-kaca', 'foto-belah', 'kotak-kuning', 'editorial-serif', 'garis-jingga', 'daftar-rapi']
/** The row's templates. `extra` is a set picked in the dialog that the row doesn't have: it comes right after the automatic one. */
export const rowSets = (extra: string | null): string[] => [AUTO_TEMPLATE, ...(extra ? [extra] : []), ...ROW_SETS]
/** The set the row has to add to show what is picked; null when it has it already. */
export const extraSet = (slug: string): string | null => (rowSets(null).includes(slug) ? null : slug)

/** The tile of Desain AI for the brand's own examples. */
const BRAND = 'brand'
/** The styles a carousel can be drawn in, Otomatis first. A style is offered only once real slides looked like its cover. */
export const AI_STYLES = [AUTO_STYLE, 'minimalis', 'bold', 'elegan', 'ceria', 'editorial', 'profesional', 'natural', 'tech'] as const satisfies readonly AiStyle[]
type AiTile = NonNullable<AiStyle> | typeof BRAND

/** The brand's own examples as Desain AI offers them. */
export interface BrandExamples {
  state: 'loading' | 'empty' | 'has' | 'failed'
  /** Posts and pictures that are picked, else all the brand has. */
  count: number
  /** Whether at least one is picked, so a carousel can follow them. */
  picked: boolean
  cover: string | null
  retry: () => void
}
/** Carousely's ready examples, each one whole carousel. */
export interface ReadyExample { id: string; title: string; style: DesignStyleId; cover: string }

/** The ready examples with every style's first ones up front, so a short list still shows all styles. */
export function readyExamples(packs: readonly { id: string; title: string; style: DesignStyleId; urls: { cover: string } }[]): ReadyExample[] {
  const nth = new Map<DesignStyleId, number>()
  return packs
    .map((pack) => {
      const round = nth.get(pack.style) ?? 0
      nth.set(pack.style, round + 1)
      return { round, item: { id: pack.id, title: pack.title, style: pack.style, cover: pack.urls.cover } }
    })
    .sort((a, b) => Math.floor(a.round / 3) - Math.floor(b.round / 3) || DESIGN_STYLE_IDS.indexOf(a.item.style) - DESIGN_STYLE_IDS.indexOf(b.item.style))
    .map(({ item }) => item)
}

/** The tile in use: without a choice the brand's examples are, when it has some picked, else Otomatis. */
export function aiTile(style: AiStyle, examples: Pick<BrandExamples, 'state' | 'picked'>): AiTile | null {
  if (style) return style
  if (examples.state === 'loading') return null
  return examples.picked ? BRAND : AUTO_STYLE
}

interface LookSource {
  choice: DesignChoice
  /** The set "Template otomatis" would use now. */
  suggested: TemplateSet
  brand: TemplateBrand
  examples: BrandExamples
  ready: readonly ReadyExample[]
}

interface PickerProps extends LookSource {
  onChange: (patch: Partial<DesignChoice>) => void
  disabled: boolean
  tabs: DesignTabsState
  costs: DesignCosts | null
}

const readyOf = (tile: string, ready: readonly ReadyExample[]) => ready.find((item) => packReference(item.id) === tile)

function LookCover({ mode, look, width, suggested, brand, examples, ready }: LookSource & { mode: DesignMode; look: string | null; width: number }) {
  if (mode === 'template') return <TemplateThumb doc={brandedPreview(templateSet(look ?? '') ?? suggested, brand)} index={0} width={width} bare />
  if (isDesignStyle(look)) return <CoverPreview id={look} palette={DESIGN_STYLES[look].preview} brand={brand.owner.brand} />
  const cover = look === BRAND ? examples.cover : readyOf(look ?? '', ready)?.cover
  if (cover) return <MediaImage src={cover} className="aspect-[4/5] w-full bg-accent-soft object-cover" />
  return look === BRAND
    ? <span className="flex aspect-[4/5] w-full items-center justify-center bg-accent-soft text-accent"><ImagePlus size={width > 100 ? 26 : 14} aria-hidden="true" /></span>
    : <span className="relative block aspect-[4/5] w-full bg-accent-soft"><Image src="/design-styles/otomatis-cover.webp" alt="" fill sizes="208px" className="object-cover" /></span>
}

function useLookText() {
  const t = useTranslations('editor.design')
  const tk = useTranslations('editor.templates.kinds')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  return (mode: DesignMode, look: string | null, { choice, ready }: Pick<LookSource, 'choice' | 'ready'>): { name: string; hint: string } => {
    if (mode === 'template') {
      const set = look === AUTO_TEMPLATE ? null : templateSet(look ?? '')
      return set
        ? { name: set.name[locale], hint: kindNames(set, tk, locale) }
        : { name: t('autoTemplate'), hint: choice.kind ? tk(choice.kind) : t('autoHint') }
    }
    const style = isDesignStyle(look) ? look : null
    if (style) return { name: t(`looks.${style}.name`), hint: t(`looks.${style}.hint`) }
    if (look === BRAND) return { name: t('brandRef.name'), hint: '' }
    const example = readyOf(look ?? '', ready)
    return example
      ? { name: t('ready.name'), hint: t(`looks.${example.style}.name`) }
      : { name: t('looks.auto.name'), hint: t('looks.auto.hint') }
  }
}

/** The look in use, whichever tab is on show. */
const lookOf = ({ choice, examples }: Pick<LookSource, 'choice' | 'examples'>) => (choice.mode === 'ai' ? aiTile(choice.style, examples) : choice.slug)

/** The name of the design in use, for the sentence under the tabs. */
function useUsedName(source: LookSource): string {
  return useLookText()(source.choice.mode, lookOf(source), source).name
}

const FRAME = (on: boolean) => `relative block overflow-hidden rounded-xl transition-shadow ${on
  ? 'shadow-[0_0_0_2px_var(--color-white),0_0_0_4px_var(--color-accent)]'
  : 'shadow-[0_0_0_1px_var(--color-hairline)] group-enabled:group-hover:shadow-[0_0_0_2px_var(--color-accent)] group-focus-visible:shadow-[0_0_0_3px_var(--color-accent)]'}`
const PICKED = <span className="absolute top-2 right-2 flex size-[22px] items-center justify-center rounded-full bg-accent text-white ring-2 ring-white"><Check size={13} strokeWidth={3} aria-hidden="true" /></span>

function Tile({ mode, look, on, first, disabled, onPick, className = '', ...source }: LookSource & { mode: DesignMode; look: string; on: boolean; first: boolean; disabled: boolean; onPick: () => void; className?: string }) {
  const t = useTranslations('editor.design')
  const { name, hint } = useLookText()(mode, look, source)
  return (
    <button type="button" role="radio" aria-checked={on} tabIndex={on || first ? 0 : -1} disabled={disabled} onClick={onPick}
      className={`group min-w-0 text-left focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${className}`}>
      <span className={FRAME(on)}>
        <LookCover mode={mode} look={look} width={280} {...source} />
        {look === AUTO_TEMPLATE && (
          <span className="absolute inset-0 flex items-end bg-gradient-to-t from-black/70 via-black/20 to-transparent p-2.5 text-white">
            <Sparkles size={18} aria-hidden="true" />
          </span>
        )}
        {on && PICKED}
      </span>
      <span className={`mt-2 line-clamp-2 text-[13px] leading-snug font-semibold ${on ? 'text-accent' : 'text-ink'}`}>{name}</span>
      <span className="line-clamp-2 text-xs text-ink-muted">{hint}</span>
    </button>
  )
}

/** What the brand's examples say of themselves, and what a tap does: use them, or go and add some. */
function useBrandTile({ choice, examples, onChange, onExamples }: Pick<PickerProps, 'choice' | 'examples' | 'onChange'> & { onExamples: () => void }) {
  const t = useTranslations('editor.design.brandRef')
  const on = choice.mode === 'ai' && aiTile(choice.style, examples) === BRAND
  const { state, count, picked } = examples
  const hint = state === 'loading' ? t('loading') : state === 'failed' ? t('failed') : on ? t('used', { count }) : state === 'has' ? t('has', { count }) : t('empty')
  return {
    on, hint,
    /** An arrow key stops here without opening anything. */
    focusOnly: !picked,
    onPick() {
      if (state === 'failed') return examples.retry()
      if (state === 'loading') return
      if (picked) onChange({ mode: 'ai', style: null })
      else onExamples()
    },
  }
}

/** Arrow keys move through a group of tiles and pick, as in any radio group; a tile that opens something only takes the focus. */
function onArrows(event: KeyboardEvent<HTMLElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
  if (!step) return
  const tiles = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]:enabled')]
  const at = tiles.indexOf(document.activeElement as HTMLButtonElement)
  if (at < 0) return
  event.preventDefault()
  const next = tiles[(at + step + tiles.length) % tiles.length]
  next.focus()
  if (!next.hasAttribute('data-opens')) next.click()
}

const quietly = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')

/**
 * "Pilih desain" on the page itself: the two ways to design as tabs, each with its covers in one row, one tap each.
 * Opening a tab only looks; the design changes when a cover is tapped.
 */
export function DesignRow({ onChange, disabled, tabs, costs, onAll, onExamples, className = '', ...source }: PickerProps & { onAll: () => void; onExamples: () => void; className?: string }) {
  const t = useTranslations('editor.design')
  const id = useId()
  const row = useRef<HTMLDivElement>(null)
  const { choice, examples } = source
  const { viewed } = tabs
  const used = useUsedName(source)
  const look = viewed === choice.mode ? lookOf(source) : null
  const brandTile = useBrandTile({ choice, examples, onChange, onExamples })
  // Stays once added, so the row doesn't shift under the finger when another tile is picked.
  const [extra, setExtra] = useState(() => extraSet(choice.slug))
  const added = extraSet(choice.slug)
  if (added && added !== extra) setExtra(added)
  // A ready example is picked among all designs: it stands right after Otomatis while it is in use.
  const ready = choice.style && readyOf(choice.style, source.ready) ? [choice.style] : []
  const looks: string[] = viewed === 'ai' ? [AUTO_STYLE, ...ready, ...AI_STYLES.slice(1)] : rowSets(extra)
  const inRow = look !== null && looks.includes(look)

  useEffect(() => {
    const box = row.current
    if (!box) return
    const tile = box.querySelector<HTMLElement>('[aria-checked=true]')
    const left = tile ? tile.offsetLeft - box.offsetLeft : 0
    if (tile && left >= box.scrollLeft && left + tile.offsetWidth <= box.scrollLeft + box.clientWidth) return
    box.scrollTo({ left: tile ? left - 48 : 0, behavior: quietly() })
  }, [look, viewed])

  function showNext() {
    const box = row.current
    if (!box) return
    const end = box.scrollLeft + box.clientWidth >= box.scrollWidth - 8
    box.scrollTo({ left: end ? 0 : box.scrollLeft + box.clientWidth * 0.8, behavior: quietly() })
  }

  return (
    <section data-tour="desain" aria-labelledby={id} className={`min-w-0 rounded-2xl border border-hairline bg-white pt-2 pb-4 ${className}`}>
      {/* The tour lights the title and the tabs together: a hole around the tabs alone ran over the title. */}
      <div data-tour="desain-tab">
      <div className="flex items-center gap-1 px-4">
        <h2 id={id} className="min-w-0 flex-1 text-base font-semibold text-ink">{t('choose')}</h2>
        <DifferenceButton tabs={tabs} id={id} />
        <button type="button" onClick={onAll} disabled={disabled} className="-mr-2 inline-flex min-h-11 shrink-0 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-accent transition-colors hover:bg-accent-soft disabled:opacity-60">
          {t('seeAll')}<ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
      <div className="px-4 pt-0.5"><DesignTabs id={id} tabs={tabs} mode={choice.mode} used={used} costs={costs} disabled={disabled} /></div>
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${viewed}`}>
        <div role="radiogroup" aria-labelledby={`${id}-tab-${viewed}`} onKeyDown={onArrows}>
          <div className="relative">
            <div ref={row} className="flex gap-3 overflow-x-auto px-4 pt-3 [scrollbar-width:none]">
              {looks.map((item, index) => (
                <Tile key={item} mode={viewed} look={item} on={item === look} first={index === 0 && !inRow && !brandTile.on} disabled={disabled}
                  onPick={() => onChange(viewed === 'ai' ? { mode: 'ai', style: item as AiStyle } : { mode: 'template', slug: item })} {...source} className="w-[110px] shrink-0" />
              ))}
            </div>
            <button type="button" onClick={showNext} aria-label={t('next')} tabIndex={-1}
              className="absolute top-[58px] right-3 hidden size-11 items-center justify-center rounded-full border border-hairline bg-white text-ink shadow-md transition-colors hover:text-accent md:flex"><ChevronRight size={20} aria-hidden="true" /></button>
          </div>
          {viewed === 'ai' && (
            <div className={`mx-4 mt-3 flex min-h-14 items-center rounded-xl ${brandTile.on ? 'shadow-[0_0_0_2px_var(--color-accent)]' : 'border border-hairline'}`}>
              <button type="button" role="radio" aria-checked={brandTile.on} tabIndex={brandTile.on ? 0 : -1} disabled={disabled || examples.state === 'loading'} onClick={brandTile.onPick} data-opens={brandTile.focusOnly || undefined}
                className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent enabled:hover:bg-accent-soft/40 disabled:opacity-60">
                <span className="w-9 shrink-0 overflow-hidden rounded-md ring-1 ring-hairline"><LookCover mode="ai" look={BRAND} width={72} {...source} /></span>
                <span className="min-w-0 flex-1">
                  <span className={`block text-[13px] font-semibold ${brandTile.on ? 'text-accent' : 'text-ink'}`}>{t('brandRef.name')}</span>
                  <span className={`block text-xs text-pretty ${examples.state === 'failed' ? 'text-red-700' : 'text-ink-muted'}`}>{brandTile.hint}</span>
                </span>
                {!brandTile.on && <ChevronRight size={16} className="shrink-0 text-accent" aria-hidden="true" />}
              </button>
              {(brandTile.on || examples.picked) && (
                <button type="button" onClick={onExamples} disabled={disabled} className="mr-1 min-h-11 shrink-0 rounded-lg px-2 text-[13px] font-semibold text-accent transition-colors hover:bg-accent-soft disabled:opacity-60">{t('brandRef.change')}</button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}

/** The design picked now, where there is no room for the row: its cover and way on one button that opens all of them. */
export function DesignButton({ onClick, disabled, ...source }: LookSource & { onClick: () => void; disabled: boolean }) {
  const t = useTranslations('editor.design')
  const { mode } = source.choice
  return (
    <button data-tour="desain" type="button" onClick={onClick} disabled={disabled}
      className="inline-flex min-h-11 max-w-full min-w-0 items-center gap-2 rounded-xl border border-accent/40 bg-white py-1 pr-3 pl-1.5 text-left transition-colors hover:border-accent hover:bg-accent-soft/40 disabled:opacity-60">
      <span className="w-7 shrink-0 overflow-hidden rounded-md ring-1 ring-hairline"><LookCover mode={mode} look={lookOf(source)} width={56} {...source} /></span>
      <span className="truncate text-[13px] font-semibold text-ink">{t(`tabs.${mode}.button`)}</span>
    </button>
  )
}

/** Ready examples shown before "Tampilkan semua": three of every style. */
const READY_SHOWN = 24

/** Every design on one page, under the same two tabs: the styles, the brand's examples and ready ones, or all templates. */
export function DesignDialog({ view, onView, onChange, disabled, tabs, costs, tint, acuan, options, extraAction, ...source }: PickerProps & {
  /** What the dialog shows: all designs, the brand's examples to pick from, or nothing (closed). */
  view: 'all' | 'examples' | null
  onView: (view: 'all' | 'examples' | null) => void
  /** The brand's colours; null when the brand has none. */
  tint: BrandTint | null
  /** The panel of the designs Desain AI follows. */
  acuan: ReactNode
  /** Picture size and logo, for Desain AI. */
  options: ReactNode
  /** Another way to begin, beside the templates. */
  extraAction?: ReactNode
}) {
  const t = useTranslations('editor.design')
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const open = view !== null
  const [allReady, setAllReady] = useState(false)
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    if (!open) dialog.current?.close()
  }, [open])
  const { choice, examples, ready } = source
  const { viewed } = tabs
  // The picked design is what the dialog opens on, in the tab on show; without one, its top.
  useEffect(() => {
    if (view !== 'all') return
    if (body.current) body.current.scrollTop = 0
    dialog.current?.querySelector('[role=radio][aria-checked=true]')?.scrollIntoView({ block: 'nearest' })
  }, [view, viewed])
  const used = useUsedName(source)
  const look = viewed === choice.mode ? lookOf(source) : null
  const brandTile = useBrandTile({ choice, examples, onChange, onExamples: () => onView('examples') })
  const packs = allReady ? ready : ready.slice(0, READY_SHOWN)
  // A single page would repeat on every slide; the editor's own gallery offers it.
  const sets = OFFERED_SETS.filter((set) => set.doc.pages.length > 1 && (!choice.kind || set.kinds.includes(choice.kind))).map((set) => set.slug)
  const looks: readonly string[] = viewed === 'ai' ? AI_STYLES : [AUTO_TEMPLATE, ...sets]
  const shown = look !== null && (look === BRAND || looks.includes(look) || packs.some((item) => packReference(item.id) === look))
  const pick = (item: string) => onChange(viewed === 'ai' ? { mode: 'ai', style: item as AiStyle } : { mode: 'template', slug: item })
  const grid = `grid grid-cols-2 gap-x-3 gap-y-4 p-1 sm:grid-cols-3 ${viewed === 'ai' ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`
  return (
    <dialog ref={dialog} onClose={() => onView(null)} aria-labelledby={`${id}-judul`}
      className="m-auto h-[min(54rem,calc(100%-2rem))] w-[min(66rem,calc(100%-2rem))] flex-col overflow-hidden rounded-2xl p-0 text-left backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px] open:flex max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none">
      <div className="flex shrink-0 items-center gap-1 border-b border-hairline px-4 py-2 sm:px-6">
        {view === 'examples' && (
          <button type="button" onClick={() => onView('all')} aria-label={t('back')} className="-ml-2 flex size-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-zinc-100"><ChevronLeft size={20} aria-hidden="true" /></button>
        )}
        <h2 id={`${id}-judul`} className="min-w-0 flex-1 text-lg font-semibold text-ink">{view === 'examples' ? t('brandRef.name') : t('choose')}</h2>
        {view === 'all' && <DifferenceButton tabs={tabs} id={id} />}
        <button type="button" onClick={() => dialog.current?.close()} aria-label={t('close')} className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink"><X size={18} aria-hidden="true" /></button>
      </div>
      {view === 'all' && <div className="shrink-0 border-b border-hairline px-4 py-3 sm:px-6"><DesignTabs id={id} tabs={tabs} mode={choice.mode} used={used} costs={costs} disabled={disabled} /></div>}
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-width:thin] sm:p-6">
        {view === 'examples' && <div className="mx-auto max-w-md">{acuan}</div>}
        {view === 'all' && (
          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${viewed}`} className="grid gap-6 md:grid-cols-[minmax(0,1fr)_15rem]">
            <div className="min-w-0 space-y-4">
              {viewed === 'template' && <KindFilter value={choice.kind} onChange={(kind) => onChange(kindPatch(choice, kind))} disabled={disabled} />}
              <div role="radiogroup" aria-labelledby={`${id}-tab-${viewed}`} onKeyDown={onArrows} className="space-y-6">
                <div className={grid}>
                  {looks.map((item, index) => <Tile key={item} mode={viewed} look={item} on={item === look} first={index === 0 && !shown} disabled={disabled} onPick={() => pick(item)} {...source} />)}
                  {viewed === 'ai' && (
                    <button type="button" role="radio" aria-checked={brandTile.on} tabIndex={brandTile.on ? 0 : -1} disabled={disabled || examples.state === 'loading'} onClick={brandTile.onPick} data-opens={brandTile.focusOnly || undefined}
                      className="group min-w-0 self-start text-left focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60">
                      <span className={FRAME(brandTile.on)}><LookCover mode="ai" look={BRAND} width={280} {...source} />{brandTile.on && PICKED}</span>
                      <span className={`mt-2 block text-[13px] leading-tight font-semibold ${brandTile.on ? 'text-accent' : 'text-ink'}`}>{t('brandRef.name')}</span>
                      <span className="mt-0.5 block text-xs text-pretty text-ink-muted">{brandTile.hint}</span>
                    </button>
                  )}
                </div>
                {viewed === 'ai' && ready.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-ink">{t('ready.title')}</h3>
                    <p className="mt-0.5 mb-2 text-xs text-pretty text-ink-muted">{t('ready.hint')}</p>
                    <div className={grid}>
                      {packs.map((item) => {
                        const reference = packReference(item.id)
                        return <Tile key={item.id} mode="ai" look={reference} on={reference === look} first={false} disabled={disabled} onPick={() => pick(reference)} {...source} />
                      })}
                    </div>
                    {packs.length < ready.length && (
                      <button type="button" onClick={() => setAllReady(true)} className="mt-3 min-h-11 rounded-full border border-hairline px-4 text-sm font-medium text-ink transition-colors hover:bg-zinc-50">{t('ready.all', { count: ready.length })}</button>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="space-y-5 md:sticky md:top-0 md:self-start">
              {viewed === 'ai' && examples.picked && (
                <button type="button" disabled={disabled} onClick={() => onView('examples')}
                  className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-hairline p-3 text-left text-[13px] font-semibold text-ink transition-colors hover:border-accent hover:bg-accent-soft/40 disabled:opacity-60">
                  <span className="min-w-0 flex-1">{t('brandRef.change')}</span>
                  <ChevronRight size={16} className="shrink-0 text-accent" aria-hidden="true" />
                </button>
              )}
              <DesignColors choice={{ ...choice, mode: viewed }} onChange={onChange} tint={tint} suggested={source.suggested} disabled={disabled} />
              {viewed === 'ai' ? options : extraAction}
            </div>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center justify-end border-t border-hairline px-4 py-3 sm:px-6">
        <button type="button" onClick={() => dialog.current?.close()} className="inline-flex min-h-11 items-center justify-center rounded-full bg-accent px-6 text-sm font-semibold text-white transition-colors hover:bg-accent-deep max-sm:w-full">{t('use')}</button>
      </div>
    </dialog>
  )
}
