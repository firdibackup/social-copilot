'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Check, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import { OFFERED_SETS, TEMPLATE_SETS, templateSet, type TemplateSet } from '@/content/templates'
import { palettePreset, paletteShortlist, presetColors } from '@/lib/brand-presets'
import { isDesignStyle, type DesignStyleId } from '@/lib/design-styles'
import { isPackReference } from '@/lib/content-basics'
import { PaletteDialog, PaletteOption } from '@/components/palette-dialog'
import { brandTint, TEMPLATE_COLOR_ROLES, type BrandTint } from '@/lib/template-brand'
import { ideaShape, isTemplateKind, shapePair, topicField, type IdeaShape, type TemplateKind } from '@/lib/template-pick'
import { coverTakesPhoto } from '@/lib/template-photos'
import { brandedPreview, KindFilter, kindNames, TemplateThumb } from './template-picker'
import type { FillOwner } from '@/lib/template-fill'

/** How Buat draws a new carousel: a Carousely template filled from the script, or slides drawn by the AI. */
export type DesignMode = 'template' | 'ai'
/** "Biar AI pilih": the set follows the idea (template-pick). */
export const AUTO_TEMPLATE = 'auto'

export interface DesignChoice {
  mode: DesignMode
  /** A set's slug, or AUTO_TEMPLATE. */
  slug: string
  /** Only templates of this kind, also for AUTO_TEMPLATE; null for every kind. */
  kind: TemplateKind | null
  /** Keep the set's own colours instead of the brand's (Template mode; Desain AI too in konten massal). */
  original: boolean
  /** A ready palette (PALETTE_PRESETS id) for this content instead of the brand's colours; null for the brand's. */
  palette: string | null
  /** Desain AI only: what its slides look like in this content. */
  style: AiStyle
}

/** Otomatis: Carousely's own pattern, whatever examples the account keeps. */
export const AUTO_STYLE = 'auto'
/** One of the brand's saved designs, as the choice stores it. */
export const groupReference = (id: string) => `ref:${id}` as const
/**
 * What Desain AI follows: a style, Otomatis, one ready example (`pack:<id>`) or one of the brand's designs (`ref:<id>`).
 * One field, so the last thing tapped is the one in use; null is Otomatis too (a choice from before).
 */
/** An attached picture is the design: no design of the list is in use. Never stored. */
export const COPIED_LOOK = 'lampiran' as const
export type AiStyle = DesignStyleId | typeof AUTO_STYLE | typeof COPIED_LOOK | `pack:${string}` | ReturnType<typeof groupReference> | null
const isAiStyle = (value: unknown): value is AiStyle => isDesignStyle(value) || value === AUTO_STYLE || (typeof value === 'string' && (isPackReference(value) || /^ref:[0-9a-zA-Z_-]{1,64}$/.test(value)))

const CHOICE_KEY = 'carousely:desain'
const lastKey = (scope: string) => `carousely:template-terakhir:${scope}`

// localStorage as an external store: every editor and tab sees a change at once, and the server renders the default.
const listeners = new Set<() => void>()
/** What the browser would not store (blocked or full): it lasts until the page closes. */
const unstored = new Map<string, string>()
export function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}
export function readStored(key: string): string | null {
  try {
    return unstored.get(key) ?? window.localStorage.getItem(key)
  } catch {
    return null
  }
}
export function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
    unstored.delete(key)
  } catch {
    unstored.set(key, value)
  }
  for (const listener of listeners) listener()
}

function parseChoice(raw: string | null): DesignChoice {
  try {
    const value = JSON.parse(raw ?? 'null')
    const slug = typeof value?.slug === 'string' && (value.slug === AUTO_TEMPLATE || templateSet(value.slug)) ? value.slug : AUTO_TEMPLATE
    return {
      mode: value?.mode === 'ai' ? 'ai' : 'template', slug, kind: isTemplateKind(value?.kind) ? value.kind : null,
      original: value?.original === true, palette: palettePreset(value?.palette)?.id ?? null,
      style: isAiStyle(value?.style) ? value.style : null,
    }
  } catch {
    return { mode: 'template', slug: AUTO_TEMPLATE, kind: null, original: false, palette: null, style: null }
  }
}

/** The owner's last design choice, remembered in the browser; Biar AI pilih at first. useEditorDesign sets the mode. */
function useDesignChoice(): [DesignChoice, (patch: Partial<DesignChoice>) => void] {
  const raw = useSyncExternalStore(subscribe, () => readStored(CHOICE_KEY), () => null)
  const choice = useMemo(() => parseChoice(raw), [raw])
  return [choice, patchChoice]
}
/** Onto what is stored now, not what was rendered: while the page hydrates that is still the server's default. */
const patchChoice = (patch: Partial<DesignChoice>) => writeStored(CHOICE_KEY, JSON.stringify({ ...parseChoice(readStored(CHOICE_KEY)), ...patch }))

/** What was picked per draft, newest last: each step of Buat (topic, slides) is an editor of its own, and a reload keeps it. */
const DRAFTS_KEY = 'carousely:desain-draft'
const DRAFTS_KEPT = 50
function parseDrafts(raw: string | null): Map<string, DesignChoice> {
  const drafts = new Map<string, DesignChoice>()
  try {
    for (const [id, choice] of JSON.parse(raw ?? '[]')) if (typeof id === 'string') drafts.set(id, parseChoice(JSON.stringify(choice)))
  } catch {
    // Not ours to read: these drafts open as new content does.
  }
  return drafts
}
/** What was picked for the first of `ids` that has a choice of its own. */
export function draftDesign(raw: string | null, ...ids: (string | undefined)[]): DesignChoice | undefined {
  const drafts = parseDrafts(raw)
  return drafts.get(ids.find((id) => id !== undefined && drafts.has(id)) ?? '')
}
export function withDraftDesign(raw: string | null, draft: string, choice: DesignChoice): string {
  const drafts = parseDrafts(raw)
  drafts.delete(draft)
  return JSON.stringify([...drafts, [draft, choice]].slice(-DRAFTS_KEPT))
}
export const keepDesign = (draft: string, choice: DesignChoice) => writeStored(DRAFTS_KEY, withDraftDesign(readStored(DRAFTS_KEY), draft, choice))

/**
 * The design of the editor on show. New content opens as Desain AI and a Boost FYP story (`boostId`) as a template
 * picked by AI, whatever was stored (the owner's decision of 2026-12-19): a mode the owner switches to lasts for this
 * content only, and so does a Desain AI style. The rest of what they change (set, kind, colours) is remembered for the next. `post` and the
 * idea its slides are `written` in are the draft, whose whole choice is kept in the browser.
 */
export function useEditorDesign(boostId?: string, post?: string, written?: string): [DesignChoice, (patch: Partial<DesignChoice>) => void, changed: DesignChoice | undefined] {
  const [stored, store] = useDesignChoice()
  const scope = boostId ?? ''
  const drafts = useSyncExternalStore(subscribe, () => readStored(DRAFTS_KEY), () => null)
  const [changed, setChanged] = useState<{ scope: string; choice: DesignChoice } | null>(null)
  const kept = useMemo(() => draftDesign(drafts, post, written), [drafts, post, written])
  const own = changed?.scope === scope ? changed.choice : kept
  const design = useMemo(() => own ?? editorChoice(stored, Boolean(boostId)), [boostId, stored, own])
  const change = (next: Partial<DesignChoice>) => {
    const choice = { ...design, ...next }
    setChanged({ scope, choice })
    const draft = post ?? written
    if (draft) keepDesign(draft, choice)
    store(next)
  }
  return [design, change, own]
}
export const editorChoice = (stored: DesignChoice, boost: boolean): DesignChoice =>
  boost ? { ...stored, mode: 'template', slug: AUTO_TEMPLATE, kind: null, style: null } : { ...stored, mode: 'ai', style: null }

/** The colours a template is filled in: its own, the picked palette's, or the brand's (null without brand colours). */
export function designTint(choice: DesignChoice, tint: BrandTint | null): BrandTint | null {
  if (choice.original) return null
  const preset = palettePreset(choice.palette)
  return preset ? brandTint(presetColors(preset)) : tint
}

/** Picking a kind keeps a chosen set of that kind; any other gives way to Biar AI pilih within the kind. */
export const kindPatch = (choice: DesignChoice, kind: TemplateKind | null): Partial<DesignChoice> =>
  !kind || templateSet(choice.slug)?.kinds.includes(kind) ? { kind } : { kind, slug: AUTO_TEMPLATE }

/** The set the account's last template draft used, so the next Biar AI pilih can take the other of the pair. */
export function useLastTemplate(scope: string): string | null {
  return useSyncExternalStore(subscribe, () => readStored(lastKey(scope)), () => null)
}
export const rememberTemplate = (scope: string, slug: string) => writeStored(lastKey(scope), slug)

/** The set Buat uses: the owner's pick, or for Biar AI pilih the idea's shape (else the typed topic's), within the kind picked, with room on its cover for an attached `photo`. */
export function chosenTemplate(choice: DesignChoice, shape: IdeaShape | null, topic: string, last: string | null, photo = false): TemplateSet {
  const picked = choice.slug === AUTO_TEMPLATE ? null : templateSet(choice.slug)
  if (picked) return picked
  const [first, second] = shapePair(shape ?? ideaShape({ title: topic }), choice.kind ?? topicField(topic))
  const set = templateSet(last === first ? second : first) ?? TEMPLATE_SETS[0]
  if (!photo || coverTakesPhoto(set.doc)) return set
  return [first, second].map(templateSet).find((other) => other && coverTakesPhoto(other.doc)) ?? set
}

const CARD = 'group relative min-w-0 text-left disabled:cursor-not-allowed disabled:opacity-60'
const RING = (on: boolean) =>
  `block rounded-lg transition-shadow ${on ? 'shadow-[0_0_0_2px_var(--color-accent)]' : 'group-hover:shadow-[0_0_0_2px_var(--color-hairline-strong,#d4d4d8)] group-focus-visible:shadow-[0_0_0_2px_var(--color-accent)]'}`

/**
 * Buat's Desain panel for a new carousel: Template Carousely (filled from the script, in the brand's colours) or
 * Desain AI (the Acuan panel, `acuan`). Picking a template only changes the preview; credits are spent on Buat.
 */
export function DesignPanel({ choice, onChange, tint, owner, suggested, acuan, disabled, aiOriginal = false }: {
  choice: DesignChoice
  onChange: (patch: Partial<DesignChoice>) => void
  /** The brand's colours for the templates; null when the brand has none. */
  tint: BrandTint | null
  /** The account's handle and brand name, shown in the previews instead of the demo's. */
  owner: FillOwner
  /** The set Biar AI pilih would use now. */
  suggested: TemplateSet
  acuan: ReactNode
  disabled: boolean
  /** Desain AI offers the template's own colours too (konten massal: a pack's slides keep the pack's colours). */
  aiOriginal?: boolean
}) {
  const t = useTranslations('editor.design')
  const tk = useTranslations('editor.templates.kinds')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  const shown = designTint(choice, tint)
  return (
    <div className="min-w-0 space-y-4">
      <h2 className="text-sm font-semibold text-ink">{t('title')}</h2>
      <div data-tour="desain" role="radiogroup" aria-label={t('title')} className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1">
        {(['ai', 'template'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={choice.mode === mode}
            disabled={disabled}
            onClick={() => onChange({ mode })}
            className={`min-h-12 rounded-lg px-2 py-1.5 text-center transition-colors disabled:opacity-60 ${
              choice.mode === mode ? 'bg-white shadow-[0_1px_3px_-1px_rgba(0,0,0,0.15)]' : 'hover:bg-white/60'
            }`}
          >
            <span className={`block text-[13px] font-semibold ${choice.mode === mode ? 'text-ink' : 'text-ink-muted'}`}>{t(`${mode}.label`)}</span>
            <span className={`block text-[11px] ${choice.mode === mode && mode === 'ai' ? 'text-accent' : 'text-ink-muted'}`}>{t(`${mode}.hint`)}</span>
          </button>
        ))}
      </div>

      {choice.mode === 'ai' ? (
        acuan
      ) : (
        <>
          <div className="space-y-2">
            <p className="text-xs font-semibold text-ink">{t('pick')}</p>
            <KindFilter value={choice.kind} onChange={(kind) => onChange(kindPatch(choice, kind))} disabled={disabled} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button data-tour="desain-template" type="button" disabled={disabled} aria-pressed={choice.slug === AUTO_TEMPLATE} onClick={() => onChange({ slug: AUTO_TEMPLATE })} className={CARD}>
              <span className={`${RING(choice.slug === AUTO_TEMPLATE)} flex aspect-[4/5] flex-col justify-end gap-1 bg-gradient-to-br from-accent to-accent-deep p-3 text-white`}>
                <span className="flex items-center gap-1 text-sm font-semibold">
                  <Sparkles size={14} aria-hidden="true" />
                  {t('auto')}
                </span>
                <span className="text-[11px] leading-snug text-white/85">{t('autoNow', { name: suggested.name[locale] })}</span>
              </span>
              {choice.slug === AUTO_TEMPLATE && <Picked label={t('picked')} />}
              <span className="mt-1 block truncate text-xs font-medium text-ink">{t('autoLabel')}</span>
              <span className="block truncate text-[11px] text-ink-muted">{choice.kind ? tk(choice.kind) : t('autoAny')}</span>
            </button>
            {/* A single page would repeat on every slide; the editor's own gallery offers it. */}
            {OFFERED_SETS.filter((set) => set.doc.pages.length > 1 && (!choice.kind || set.kinds.includes(choice.kind))).map((set) => (
              <button key={set.slug} type="button" disabled={disabled} aria-pressed={choice.slug === set.slug} onClick={() => onChange({ slug: set.slug })} className={CARD}>
                <span className={RING(choice.slug === set.slug)}>
                  <TemplateThumb doc={brandedPreview(set, { tint: shown, owner })} index={0} width={160} />
                </span>
                {choice.slug === set.slug && <Picked label={t('picked')} />}
                <span className="mt-1 block truncate text-xs font-medium text-ink">{set.name[locale]}</span>
                <span className="block truncate text-[11px] text-ink-muted">{kindNames(set, tk, locale)}</span>
              </button>
            ))}
          </div>
        </>
      )}

      <DesignColors choice={choice} onChange={onChange} tint={tint} suggested={suggested} disabled={disabled} aiOriginal={aiOriginal} />
    </div>
  )
}

/** The colours of the design: the brand's, the template's own, or a ready palette. */
export function DesignColors({ choice, onChange, tint, suggested, disabled, aiOriginal = false }: {
  choice: DesignChoice
  onChange: (patch: Partial<DesignChoice>) => void
  tint: BrandTint | null
  suggested: TemplateSet
  disabled: boolean
  aiOriginal?: boolean
}) {
  const t = useTranslations('editor.design')
  const colorsId = useId()
  const template = choice.mode === 'template'
  const offersOwn = template || aiOriginal
  // A template keeps its own colours when asked to and, in Template mode, when the brand has none.
  const own = (offersOwn && choice.original) || (template && !choice.palette && !tint)
  const palette = own ? null : choice.palette
  const roles = TEMPLATE_COLOR_ROLES[choice.slug === AUTO_TEMPLATE ? suggested.slug : choice.slug]
  const sources: { key: 'brand' | 'template'; checked: boolean; swatches: string[]; patch: Partial<DesignChoice>; off: boolean }[] = [
    { key: 'brand' as const, checked: !own && !palette, swatches: tint ? [tint.utama, tint.aksen] : [], patch: { original: false, palette: null }, off: template && !tint },
    ...(offersOwn
      ? [{ key: 'template' as const, checked: own, swatches: template ? [roles?.utama[0], roles?.aksen[0]].filter((hex) => hex !== undefined) : [], patch: { original: true, palette: null }, off: false }]
      : []),
  ]
  return (
    <div className="space-y-2">
      <p id={colorsId} className="text-xs font-semibold text-ink">{t('colors.title')}</p>
      <div role="radiogroup" aria-labelledby={colorsId} className="space-y-2">
        <div className={`grid gap-1 rounded-xl bg-zinc-100 p-1 ${offersOwn ? 'grid-cols-2' : 'grid-cols-1'}`}>
          {sources.map((source) => (
            <button
              key={source.key}
              type="button"
              role="radio"
              aria-checked={source.checked}
              disabled={disabled || source.off}
              onClick={() => onChange(source.patch)}
              className={`flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed ${
                source.checked ? 'bg-white text-ink shadow-[0_1px_3px_-1px_rgba(0,0,0,0.15)]' : 'text-ink-muted enabled:hover:bg-white/60'
              }`}
            >
              {source.swatches.length > 0 && (
                <span className="flex shrink-0 -space-x-1" aria-hidden="true">
                  {source.swatches.map((hex, index) => (
                    <span key={index} className="size-3.5 rounded-full ring-1 ring-black/10" style={{ background: hex }} />
                  ))}
                </span>
              )}
              {t(`colors.${source.key}`)}
            </button>
          ))}
        </div>
        <p className="pt-1 text-[11px] font-medium text-ink-muted">{t('colors.presets')}</p>
        <div className="grid grid-cols-4 gap-x-2 gap-y-2.5">
          {paletteShortlist(palette, 8).map((preset) => (
            <PaletteOption key={preset.id} preset={preset} picked={palette === preset.id} disabled={disabled} onPick={() => onChange({ original: false, palette: preset.id })} />
          ))}
        </div>
      </div>
      <PaletteDialog picked={palette} disabled={disabled} onPick={(preset) => onChange({ original: false, palette: preset.id })} />
      {template && !tint && (
        <p className="text-xs leading-relaxed text-ink-muted">
          {t('noColors')}{' '}
          <Link href="/brand" className="font-medium text-accent underline underline-offset-2">
            {t('brandLink')}
          </Link>
        </p>
      )}
    </div>
  )
}

function Picked({ label }: { label: string }) {
  return (
    <span className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-accent text-white ring-2 ring-white">
      <Check size={12} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  )
}
