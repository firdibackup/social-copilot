'use client'

import { Check, ChevronRight, Sparkles, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { CoverPreview } from '@/components/design-style-picker'
import { MediaImage } from '@/components/media-image'
import { OFFERED_SETS, templateSet, type TemplateSet } from '@/content/templates'
import type { BrandReference } from '@/lib/brand-options'
import { packReference } from '@/lib/content-basics'
import { DESIGN_STYLE_IDS, DESIGN_STYLES, isDesignStyle, type DesignStyleId } from '@/lib/design-styles'
import type { BrandTint } from '@/lib/template-brand'
import { matchesPack } from '@/lib/template-search'
import { AiDesigns } from './ai-designs'
import { AUTO_STYLE, AUTO_TEMPLATE, COPIED_LOOK, DesignColors, groupReference, kindPatch, type AiStyle, type DesignChoice, type DesignMode } from './design-panel'
import { DesignTabs, DifferenceButton, type DesignCosts, type DesignTabsState } from './design-tabs'
import type { AcuanState } from './reference-picker'
import { brandedPreview, KindFilter, kindNames, TemplateThumb, type TemplateBrand } from './template-picker'

/** The sets the row shows: six that look nothing alike. */
const ROW_SETS = ['kartu-kaca', 'foto-belah', 'kotak-kuning', 'editorial-serif', 'garis-jingga', 'daftar-rapi']
/** The row's templates. `extra` is a set picked in the dialog that the row doesn't have: it comes right after the automatic one. */
export const rowSets = (extra: string | null): string[] => [AUTO_TEMPLATE, ...(extra ? [extra] : []), ...ROW_SETS]
/** The set the row has to add to show what is picked; null when it has it already. */
export const extraSet = (slug: string): string | null => (rowSets(null).includes(slug) ? null : slug)

/** The styles a carousel can be drawn in, Otomatis first. A style is offered only once real slides looked like its cover. */
export const AI_STYLES = [AUTO_STYLE, 'minimalis', 'bold', 'elegan', 'ceria', 'editorial', 'profesional', 'natural', 'tech'] as const satisfies readonly AiStyle[]

/** Carousely's ready examples, each one whole carousel. */
export interface ReadyExample {
  reference: string
  style: DesignStyleId
  cover: string
  /** The line of business it stands for in the short row; the first one that fits. */
  topic?: ExampleTopic
}
/** The short row of ready examples, named by what an owner sells instead of a design's English title. */
const EXAMPLE_TOPICS = ['kafe', 'roti', 'restoran', 'kecantikan', 'wisata', 'kesehatan'] as const
export type ExampleTopic = (typeof EXAMPLE_TOPICS)[number]

/** The ready examples with every style's first ones up front, so a short list still shows all styles. */
export function readyExamples(packs: readonly { id: string; title: string; style: DesignStyleId; urls: { cover: string } }[]): ReadyExample[] {
  const nth = new Map<DesignStyleId, number>()
  const topics = new Map<string, ExampleTopic>()
  for (const topic of EXAMPLE_TOPICS) {
    const pack = packs.find((item) => !topics.has(item.id) && matchesPack(item.title, '', topic))
    if (pack) topics.set(pack.id, topic)
  }
  return packs
    .map((pack) => {
      const round = nth.get(pack.style) ?? 0
      nth.set(pack.style, round + 1)
      return { round, item: { reference: packReference(pack.id), style: pack.style, cover: pack.urls.cover, topic: topics.get(pack.id) } }
    })
    .sort((a, b) => Math.floor(a.round / 3) - Math.floor(b.round / 3) || DESIGN_STYLE_IDS.indexOf(a.item.style) - DESIGN_STYLE_IDS.indexOf(b.item.style))
    .map(({ item }) => item)
}

/** What Desain AI follows now: Otomatis until something is tapped, and again when the design that was picked is gone. `groups` is null while unknown. */
export function aiTile(style: AiStyle, groups: readonly Pick<BrandReference, 'id'>[] | null): NonNullable<AiStyle> {
  if (!style) return AUTO_STYLE
  return style.startsWith('ref:') && groups && !groups.some((group) => groupReference(group.id) === style) ? AUTO_STYLE : style
}

export interface LookSource {
  choice: DesignChoice
  /** The set "Template otomatis" would use now. */
  suggested: TemplateSet
  brand: TemplateBrand
  /** The brand's own designs; null while they load or when they could not be read. */
  groups: readonly BrandReference[] | null
  ready: readonly ReadyExample[]
}

/** Examples of one style, by what tells them apart. */
const OWN_NAMES: Record<string, 'daun' | 'hijau' | 'krem' | undefined> = { 'pack:EAHJ_Nva7dI': 'daun', 'pack:EAG_mnb2rJU': 'hijau', 'pack:EAG3d2sl_KA': 'krem' }

const readyOf = (look: string | null, ready: readonly ReadyExample[]) => ready.find((item) => item.reference === look)
const groupOf = (look: string | null, groups: LookSource['groups']) => groups?.find((group) => groupReference(group.id) === look)

export function LookCover({ mode, look, width, suggested, brand, groups, ready }: LookSource & { mode: DesignMode; look: string | null; width: number }) {
  if (mode === 'template') return <TemplateThumb doc={brandedPreview(templateSet(look ?? '') ?? suggested, brand)} index={0} width={width} bare />
  if (isDesignStyle(look)) return <CoverPreview id={look} palette={DESIGN_STYLES[look].preview} brand={brand.owner.brand} />
  const cover = groupOf(look, groups)?.images[0]?.url ?? readyOf(look, ready)?.cover
  return cover
    ? <MediaImage src={cover} className="aspect-[4/5] w-full bg-accent-soft object-cover" />
    : <span className="relative block aspect-[4/5] w-full bg-accent-soft"><Image src="/design-styles/otomatis-cover.webp" alt="" fill sizes="208px" className="object-cover" /></span>
}

/** A design's name: short on its own tile, `full` where it stands alone and has to say where it comes from. */
export function useLookText() {
  const t = useTranslations('editor.design')
  const tk = useTranslations('editor.templates.kinds')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  return (mode: DesignMode, look: string | null, { choice, groups, ready }: Pick<LookSource, 'choice' | 'groups' | 'ready'>): { name: string; hint: string; full?: string } => {
    if (mode === 'template') {
      const set = look === AUTO_TEMPLATE ? null : templateSet(look ?? '')
      return set
        ? { name: set.name[locale], hint: kindNames(set, tk, locale) }
        : { name: t('autoTemplate'), hint: choice.kind ? tk(choice.kind) : t('autoHint') }
    }
    if (look === COPIED_LOOK) return { name: t('attached'), hint: '' }
    const style = isDesignStyle(look) ? look : null
    if (style) return { name: t(`looks.${style}.name`), hint: t(`looks.${style}.hint`) }
    const group = groupOf(look, groups)
    if (group) {
      const name = group.source === 'instagram' ? group.title ?? t('ways.untitled', { count: group.images.length }) : group.source === 'discovery' ? group.sourceLabel : t('ways.uploaded')
      return { name, hint: '', full: t(group.source === 'instagram' ? 'ways.full.mine' : group.source === 'discovery' ? 'ways.full.other' : 'ways.full.uploaded', { name }) }
    }
    const example = readyOf(look, ready)
    if (example) {
      const own = OWN_NAMES[example.reference]
      const name = own ? t(`ways.names.${own}`) : example.topic ? t(`ways.topics.${example.topic}`) : t(`looks.${example.style}.name`)
      return { name, hint: '', full: t('ways.full.example', { name }) }
    }
    // Picked before, and its picture is still on the way: no wrong name meanwhile.
    if (look?.startsWith('ref:') || look?.startsWith('pack:')) return { name: t('ways.picked'), hint: '' }
    return { name: t('looks.auto.name'), hint: t('looks.auto.hint') }
  }
}

/** The look in use. */
const lookOf = ({ choice, groups }: Pick<LookSource, 'choice' | 'groups'>) => (choice.mode === 'ai' ? aiTile(choice.style, groups) : choice.slug)

/** The name of the design in use. */
function useUsedName(source: LookSource): string {
  const { name, full } = useLookText()(source.choice.mode, lookOf(source), source)
  return full ?? name
}

const FRAME = (on: boolean) => `relative block overflow-hidden rounded-xl transition-shadow ${on
  ? 'shadow-[0_0_0_2px_var(--color-white),0_0_0_4px_var(--color-accent)]'
  : 'shadow-[0_0_0_1px_var(--color-hairline)] group-enabled:group-hover:shadow-[0_0_0_2px_var(--color-accent)] group-focus-visible:shadow-[0_0_0_3px_var(--color-accent)]'}`
const PICKED = <span className="absolute top-2 right-2 flex size-[22px] items-center justify-center rounded-full bg-accent text-white ring-2 ring-white"><Check size={13} strokeWidth={3} aria-hidden="true" /></span>

function Tile({ mode, look, on, first, disabled, onPick, className = '', ...source }: LookSource & { mode: DesignMode; look: string; on: boolean; first: boolean; disabled: boolean; onPick: () => void; className?: string }) {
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

/** Arrow keys move through a group of tiles and pick, as in any radio group. */
function onArrows(event: KeyboardEvent<HTMLElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
  if (!step) return
  const tiles = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=radio]:enabled')]
  const at = tiles.indexOf(document.activeElement as HTMLButtonElement)
  if (at < 0) return
  event.preventDefault()
  const next = tiles[(at + step + tiles.length) % tiles.length]
  next.focus()
  next.click()
}

const quietly = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth')

interface PickerProps extends LookSource {
  onChange: (patch: Partial<DesignChoice>) => void
  disabled: boolean
  tabs: DesignTabsState
  costs: DesignCosts | null
  /** The brand's designs and Carousely's examples, as they load. */
  acuan: AcuanState
  /** The connected account; null while none is. */
  instagramUsername: string | null
  tint: BrandTint | null
  /** The attached picture whose design is copied. */
  attachedCover: string | null
  /** Picture size and logo, for Desain AI. */
  options: ReactNode
}

/**
 * "Pilih desain" on the page itself: the two ways to design as tabs, one tap each. Desain AI shows its three ways,
 * Template one row of covers. Opening a tab uses it, with what was picked in it last.
 */
export function DesignRow({ onChange, disabled, tabs, costs, onAll, acuan, instagramUsername, attachedCover, tint, options, ...source }: PickerProps & { onAll: () => void }) {
  const t = useTranslations('editor.design')
  const id = useId()
  const row = useRef<HTMLDivElement>(null)
  const { choice } = source
  const viewed = choice.mode
  const look = lookOf(source)
  // Stays once added, so the row doesn't shift under the finger when another tile is picked.
  const [extra, setExtra] = useState(() => extraSet(choice.slug))
  const added = extraSet(choice.slug)
  if (added && added !== extra) setExtra(added)
  const looks = rowSets(extra)
  const inRow = looks.includes(look)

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
    <section data-tour="desain" aria-labelledby={id} className="min-w-0 rounded-2xl border border-hairline bg-white pt-2 pb-4">
      {/* The tour lights the title and the tabs together: a hole around the tabs alone ran over the title. */}
      <div data-tour="desain-tab">
      <div className="flex items-center gap-1 px-4">
        <h2 id={id} className="min-w-0 flex-1 text-base font-semibold text-ink">{t('choose')}</h2>
        <DifferenceButton tabs={tabs} id={id} />
      </div>
      <div className="px-4 pt-0.5"><DesignTabs id={id} tabs={tabs} mode={viewed} onMode={(mode) => onChange({ mode })} costs={costs} disabled={disabled} /></div>
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${viewed}`}>
        {viewed === 'ai' ? (
          <div className="px-4 pt-3">
            <AiDesigns {...source} acuan={acuan} instagramUsername={instagramUsername} attachedCover={attachedCover} disabled={disabled} onChange={(style) => onChange({ mode: 'ai', style })}
              options={<><DesignColors choice={{ ...choice, mode: 'ai' }} onChange={onChange} tint={tint} suggested={source.suggested} disabled={disabled} />{options}</>} />
          </div>
        ) : (
          <>
            <div role="radiogroup" aria-labelledby={`${id}-tab-${viewed}`} onKeyDown={onArrows} className="relative">
              <div ref={row} className="flex gap-3 overflow-x-auto px-4 pt-3 [scrollbar-width:none]">
                {looks.map((item, index) => (
                  <Tile key={item} mode="template" look={item} on={item === look} first={index === 0 && !inRow} disabled={disabled} onPick={() => onChange({ mode: 'template', slug: item })} {...source} className="w-[110px] shrink-0" />
                ))}
              </div>
              <button type="button" onClick={showNext} aria-label={t('next')} tabIndex={-1}
                className="absolute top-[58px] right-3 hidden size-11 items-center justify-center rounded-full border border-hairline bg-white text-ink shadow-md transition-colors hover:text-accent md:flex"><ChevronRight size={20} aria-hidden="true" /></button>
            </div>
            <button type="button" onClick={onAll} disabled={disabled} className="mt-2 ml-2 inline-flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-accent transition-colors hover:bg-accent-soft disabled:opacity-60">
              {t('seeAll')}<ChevronRight size={15} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </section>
  )
}

/**
 * The design every slide gets, once above Slide 1: what was tapped last, by name. `attached` is the picture whose
 * design is copied instead, with the way back to the design from before.
 */
export function DesignInUse({ onClick, disabled, attached, help, ...source }: LookSource & {
  onClick: () => void
  disabled: boolean
  attached: { cover: string; onRemove: () => void } | null
  help?: ReactNode
}) {
  const t = useTranslations('editor.design')
  const used = useUsedName(source)
  return (
    <section data-tour="desain" aria-label={t('inUse')} className="flex scroll-mt-3 items-center gap-3 rounded-2xl border border-hairline bg-white py-2 pr-2 pl-2.5">
      <span className="block w-9 shrink-0 overflow-hidden rounded-md ring-1 ring-hairline">
        {/* eslint-disable-next-line @next/next/no-img-element -- a picture of this browser or a signed link */}
        {attached ? <img src={attached.cover} alt="" className="aspect-[4/5] w-full object-cover" /> : <LookCover mode={source.choice.mode} look={lookOf(source)} width={72} {...source} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-ink-muted">{t('inUse')}</span>
        <span title={attached ? undefined : used} className={`text-sm leading-snug font-semibold text-ink ${attached ? 'line-clamp-2' : 'block truncate'}`}>{attached ? t('attached') : used}</span>
        {attached && <button type="button" onClick={attached.onRemove} disabled={disabled} className="-my-1 flex min-h-11 max-w-full items-center text-left text-[13px] font-semibold text-accent hover:underline disabled:opacity-60 md:min-h-8"><span className="truncate">{t('backTo', { name: used })}</span></button>}
      </span>
      {help}
      <button type="button" onClick={onClick} disabled={disabled} className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-hairline px-4 text-[13px] font-semibold text-ink transition-colors hover:border-accent hover:text-accent disabled:opacity-60 md:min-h-10">{t('change')}</button>
    </section>
  )
}

/** Every design on one page, under the same two tabs. */
export function DesignDialog({ open, onClose, onChange, disabled, tabs, costs, tint, acuan, instagramUsername, attachedCover, options, extraAction, ...source }: PickerProps & {
  open: boolean
  onClose: () => void
  /** Another way to begin, beside the templates. */
  extraAction?: ReactNode
}) {
  const t = useTranslations('editor.design')
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    if (!open) dialog.current?.close()
  }, [open])
  const { choice } = source
  const viewed = choice.mode
  // The picked template is what the dialog opens on; without one, its top (never the colours below).
  useEffect(() => {
    if (!open) return
    if (body.current) body.current.scrollTop = 0
    dialog.current?.querySelector('[data-looks] [aria-checked=true]')?.scrollIntoView({ block: 'nearest' })
  }, [open, viewed])
  const look = lookOf(source)
  // A single page would repeat on every slide; the editor's own gallery offers it.
  const sets = OFFERED_SETS.filter((set) => set.doc.pages.length > 1 && (!choice.kind || set.kinds.includes(choice.kind))).map((set) => set.slug)
  const looks: readonly string[] = [AUTO_TEMPLATE, ...sets]
  const shown = looks.includes(look)
  return (
    <dialog ref={dialog} onClose={(event) => { if (event.target === event.currentTarget) onClose() }} aria-labelledby={`${id}-judul`}
      className="m-auto h-[min(54rem,calc(100%-2rem))] w-[min(66rem,calc(100%-2rem))] flex-col overflow-hidden rounded-2xl p-0 text-left backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px] open:flex max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none">
      <div className="flex shrink-0 items-center gap-1 border-b border-hairline px-4 py-2 sm:px-6">
        <h2 id={`${id}-judul`} className="min-w-0 flex-1 text-lg font-semibold text-ink">{t('choose')}</h2>
        {open && <DifferenceButton tabs={tabs} id={id} />}
        <button type="button" onClick={() => dialog.current?.close()} aria-label={t('close')} className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink"><X size={18} aria-hidden="true" /></button>
      </div>
      {open && <div className="shrink-0 border-b border-hairline px-4 py-3 sm:px-6"><DesignTabs id={id} tabs={tabs} mode={viewed} onMode={(mode) => onChange({ mode })} costs={costs} disabled={disabled} /></div>}
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-width:thin] sm:p-6">
        {open && (
          <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${viewed}`} className="grid gap-6 md:grid-cols-[minmax(0,1fr)_15rem]">
            <div className="min-w-0 space-y-4">
              {viewed === 'ai' ? (
                <AiDesigns {...source} acuan={acuan} instagramUsername={instagramUsername} attachedCover={attachedCover} disabled={disabled} onChange={(style) => onChange({ mode: 'ai', style })} options={null} />
              ) : (
                <>
                  <KindFilter value={choice.kind} onChange={(kind) => onChange(kindPatch(choice, kind))} disabled={disabled} />
                  <div data-looks role="radiogroup" aria-labelledby={`${id}-tab-${viewed}`} onKeyDown={onArrows} className="grid grid-cols-2 gap-x-3 gap-y-4 p-1 sm:grid-cols-3 lg:grid-cols-4">
                    {looks.map((item, index) => <Tile key={item} mode="template" look={item} on={item === look} first={index === 0 && !shown} disabled={disabled} onPick={() => onChange({ mode: 'template', slug: item })} {...source} />)}
                  </div>
                </>
              )}
            </div>
            <div className="space-y-5 md:sticky md:top-0 md:self-start">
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
