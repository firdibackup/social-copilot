'use client'

import { Check, ChevronLeft, ChevronRight, Sparkles, X } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { MediaImage } from '@/components/media-image'
import { MimoMascot } from '@/components/mimo-mascot'
import { OFFERED_SETS, templateSet, type TemplateSet } from '@/content/templates'
import type { BrandTint } from '@/lib/template-brand'
import { AUTO_TEMPLATE, DesignColors, kindPatch, type DesignChoice } from './design-panel'
import { brandedPreview, KindFilter, kindNames, TemplateThumb, type TemplateBrand } from './template-picker'

/** What one tile stands for: slides drawn by the AI, the template the AI picks (AUTO_TEMPLATE), or a set's slug. */
const AI_LOOK = 'ai'
const lookOf = (choice: DesignChoice) => (choice.mode === 'ai' ? AI_LOOK : choice.slug)
const lookPatch = (look: string): Partial<DesignChoice> => (look === AI_LOOK ? { mode: 'ai' } : { mode: 'template', slug: look })

/** The sets the row shows: six that look nothing alike. */
const ROW_SETS = ['kartu-kaca', 'foto-belah', 'kotak-kuning', 'editorial-serif', 'garis-jingga', 'daftar-rapi']
/** The row's tiles. `extra` is a set picked in the dialog that the row doesn't have: it comes right after the two AI tiles. */
export const rowLooks = (extra: string | null): string[] => [AI_LOOK, AUTO_TEMPLATE, ...(extra ? [extra] : []), ...ROW_SETS]
/** The set the row has to add to show what is picked; null when it has it already. */
export const extraLook = (look: string): string | null => (rowLooks(null).includes(look) ? null : look)

interface LookSource {
  choice: DesignChoice
  /** A picture of what Desain AI follows now; null without one. */
  aiCover: string | null
  /** The set "Template otomatis" would use now. */
  suggested: TemplateSet
  brand: TemplateBrand
}

interface PickerProps extends LookSource {
  onChange: (patch: Partial<DesignChoice>) => void
  disabled: boolean
}

function LookCover({ look, width, aiCover, suggested, brand }: LookSource & { look: string; width: number }) {
  const t = useTranslations('editor.design')
  if (look === AI_LOOK) {
    return aiCover
      ? <MediaImage src={aiCover} className="aspect-[4/5] w-full bg-accent-soft object-cover" />
      : (
        <span className="flex aspect-[4/5] w-full flex-col items-center justify-center gap-2 bg-accent-soft text-center text-xs font-medium text-balance text-accent">
          {width > 100 ? <><MimoMascot size={56} mood="smile" /><span className="px-2">{t('aiCover')}</span></> : <Sparkles size={14} aria-hidden="true" />}
        </span>
      )
  }
  return <TemplateThumb doc={brandedPreview(templateSet(look) ?? suggested, brand)} index={0} width={width} bare />
}

function useLookText() {
  const t = useTranslations('editor.design')
  const tk = useTranslations('editor.templates.kinds')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  return (look: string, choice: DesignChoice): { name: string; hint: string } => {
    if (look === AI_LOOK) return { name: t('ai.label'), hint: t('recommended') }
    const set = look === AUTO_TEMPLATE ? null : templateSet(look)
    return set
      ? { name: set.name[locale], hint: kindNames(set, tk, locale) }
      : { name: t('autoTemplate'), hint: choice.kind ? tk(choice.kind) : t('autoHint') }
  }
}

function Tile({ look, on, disabled, onPick, className = '', ...source }: LookSource & { look: string; on: boolean; disabled: boolean; onPick: () => void; className?: string }) {
  const t = useTranslations('editor.design')
  const { name, hint } = useLookText()(look, source.choice)
  return (
    <button type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} disabled={disabled} onClick={onPick}
      data-tour={look === AUTO_TEMPLATE ? 'desain-template' : undefined}
      className={`group min-w-0 text-left focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${className}`}>
      <span className={`relative block overflow-hidden rounded-xl transition-shadow ${on
        ? 'shadow-[0_0_0_2px_var(--color-white),0_0_0_4px_var(--color-accent)]'
        : 'shadow-[0_0_0_1px_var(--color-hairline)] group-enabled:group-hover:shadow-[0_0_0_2px_var(--color-accent)] group-focus-visible:shadow-[0_0_0_3px_var(--color-accent)]'}`}>
        <LookCover look={look} width={280} {...source} />
        {look === AUTO_TEMPLATE && (
          <span className="absolute inset-0 flex items-end bg-gradient-to-t from-black/70 via-black/20 to-transparent p-2.5 text-white">
            <span className="flex items-center gap-1 text-xs font-semibold"><Sparkles size={13} aria-hidden="true" />{t('autoBadge')}</span>
          </span>
        )}
        {on && <span className="absolute top-2 right-2 flex size-[22px] items-center justify-center rounded-full bg-accent text-white ring-2 ring-white"><Check size={13} strokeWidth={3} aria-hidden="true" /></span>}
      </span>
      <span className={`mt-2 block truncate text-[13px] font-semibold ${on ? 'text-accent' : 'text-ink'}`}>{name}</span>
      <span className="block truncate text-xs text-ink-muted">{hint}</span>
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

/** "Pilih desain" on the page itself: a row of covers in the brand's colours, one tap each, and the way to all of them. */
export function DesignRow({ onChange, disabled, onAll, className = '', ...source }: PickerProps & { onAll: () => void; className?: string }) {
  const t = useTranslations('editor.design')
  const title = useId()
  const row = useRef<HTMLDivElement>(null)
  const look = lookOf(source.choice)
  // Stays once added, so the row doesn't shift under the finger when another tile is picked.
  const [extra, setExtra] = useState(() => extraLook(look))
  const added = extraLook(look)
  if (added && added !== extra) setExtra(added)

  useEffect(() => {
    const box = row.current
    const tile = box?.querySelector<HTMLElement>('[aria-checked=true]')
    if (!box || !tile) return
    const left = tile.offsetLeft - box.offsetLeft
    if (left >= box.scrollLeft && left + tile.offsetWidth <= box.scrollLeft + box.clientWidth) return
    box.scrollTo({ left: left - 48, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [look])

  return (
    <section data-tour="desain" aria-labelledby={title} className={`rounded-2xl border border-hairline bg-white pt-3 pb-4 ${className}`}>
      <div className="flex items-center gap-2 px-4">
        <h2 id={title} className="min-w-0 flex-1 text-base font-semibold text-ink">{t('choose')}</h2>
        <button type="button" onClick={onAll} disabled={disabled} className="-mr-2 inline-flex min-h-11 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-accent transition-colors hover:bg-accent-soft disabled:opacity-60">
          {t('seeAll')}<ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
      <div ref={row} role="radiogroup" aria-labelledby={title} onKeyDown={onArrows} className="flex gap-3 overflow-x-auto px-4 pt-1.5 [scrollbar-width:none]">
        {rowLooks(extra).map((item) => (
          <Tile key={item} look={item} on={item === look} disabled={disabled} onPick={() => onChange(lookPatch(item))} {...source} className="w-30 shrink-0" />
        ))}
      </div>
    </section>
  )
}

/** The design picked now, where there is no room for the row: its cover and name on one button that opens all of them. */
export function DesignButton({ onClick, disabled, ...source }: LookSource & { onClick: () => void; disabled: boolean }) {
  const t = useTranslations('editor.design')
  const look = lookOf(source.choice)
  const { name } = useLookText()(look, source.choice)
  return (
    <button data-tour="desain" type="button" onClick={onClick} disabled={disabled}
      className="inline-flex min-h-11 max-w-full min-w-0 items-center gap-2 rounded-xl border border-accent/40 bg-white py-1 pr-3 pl-1.5 text-left transition-colors hover:border-accent hover:bg-accent-soft/40 disabled:opacity-60">
      <span className="w-7 shrink-0 overflow-hidden rounded-md ring-1 ring-hairline"><LookCover look={look} width={56} {...source} /></span>
      <span className="min-w-0">
        <span className="block text-[11px] leading-tight text-ink-muted">{t('title')}</span>
        <span className="block max-w-36 truncate text-[13px] leading-tight font-semibold text-ink">{name}</span>
      </span>
    </button>
  )
}

/** Every design on one page: the AI's two, the owner's own examples, all templates, and their colours. */
export function DesignDialog({ open, onClose, onChange, disabled, tint, acuan, acuanSummary, options, extraAction, ...source }: PickerProps & {
  open: boolean
  onClose: () => void
  /** The brand's colours; null when the brand has none. */
  tint: BrandTint | null
  /** The panel of the designs Desain AI follows. */
  acuan: ReactNode
  acuanSummary: string
  /** Picture size and logo, for Desain AI. */
  options: ReactNode
  /** Another way to begin, under the colours. */
  extraAction?: ReactNode
}) {
  const t = useTranslations('editor.design')
  const title = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [examples, setExamples] = useState(false)
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
    if (!open) dialog.current?.close()
  }, [open])
  const { choice } = source
  const look = lookOf(choice)
  const looks = [
    AI_LOOK, AUTO_TEMPLATE,
    // A single page would repeat on every slide; the editor's own gallery offers it.
    ...OFFERED_SETS.filter((set) => set.doc.pages.length > 1 && (!choice.kind || set.kinds.includes(choice.kind))).map((set) => set.slug),
  ]
  return (
    <dialog ref={dialog} onClose={() => { setExamples(false); onClose() }} aria-labelledby={title}
      className="m-auto h-[min(54rem,calc(100%-2rem))] w-[min(66rem,calc(100%-2rem))] flex-col overflow-hidden rounded-2xl p-0 text-left backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px] open:flex max-sm:m-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none">
      <div className="flex shrink-0 items-center gap-2 border-b border-hairline px-4 py-3 sm:px-6">
        {examples && (
          <button type="button" onClick={() => setExamples(false)} aria-label={t('back')} className="-ml-2 flex size-10 items-center justify-center rounded-full text-ink transition-colors hover:bg-zinc-100"><ChevronLeft size={20} aria-hidden="true" /></button>
        )}
        <div className="min-w-0 flex-1">
          <h2 id={title} className="text-lg font-semibold text-ink">{t(examples ? 'examples' : 'choose')}</h2>
          {!examples && <p className="text-xs text-ink-muted">{t('chooseHint')}</p>}
        </div>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={t('close')} className="-mr-2 flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink"><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-width:thin] sm:p-6">
        {open && examples && <div className="mx-auto max-w-md">{acuan}</div>}
        {open && !examples && (
          <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_15rem]">
            <div className="min-w-0 space-y-4">
              <KindFilter value={choice.kind} onChange={(kind) => onChange(kindPatch(choice, kind))} disabled={disabled} />
              <div role="radiogroup" aria-labelledby={title} onKeyDown={onArrows} className="grid grid-cols-2 gap-x-3 gap-y-4 p-1 sm:grid-cols-3 lg:grid-cols-4">
                {looks.map((item) => <Tile key={item} look={item} on={item === look} disabled={disabled} onPick={() => onChange(lookPatch(item))} {...source} />)}
              </div>
            </div>
            <div className="space-y-5 md:sticky md:top-0 md:self-start">
              <button type="button" disabled={disabled} onClick={() => { onChange(lookPatch(AI_LOOK)); setExamples(true) }}
                className="flex w-full items-center gap-2 rounded-xl border border-hairline p-3 text-left transition-colors hover:border-accent hover:bg-accent-soft/40 disabled:opacity-60">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-ink">{t('examples')}</span>
                  <span className="block text-xs text-ink-muted">{acuanSummary}</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-accent" aria-hidden="true" />
              </button>
              <DesignColors choice={choice} onChange={onChange} tint={tint} suggested={source.suggested} disabled={disabled} />
              {choice.mode === 'ai' && options}
              {extraAction}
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
