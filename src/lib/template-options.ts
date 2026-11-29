
import { createTranslator } from 'use-intl/core'
import type { Locale } from '@/i18n/locale-config'
import idMessages from '../../messages/id/editor.json'
import enMessages from '../../messages/en/editor.json'
/** Design templates: the admin's example slides, shared by Admin › Template, the AI analysis and Buat Konten. */
import { isPackId, REFERENCE_LABELS, type Picker, type ReferenceLabel, type SlideRole } from './brand-options'
import { DESIGN_STYLE_IDS, isDesignStyle, styleChain, type DesignStyleId } from './design-styles'

export type TemplateStatus = 'pending' | 'ready' | 'failed'

export const TEMPLATE_STATUS_LABELS: Record<TemplateStatus, string> = {
  pending: 'Belum dianalisis',
  ready: 'Siap',
  failed: 'Gagal dianalisis',
}

export const NOTE_MAX_LENGTH = 300

export interface DesignTemplate {
  id: string
  /** The file it came from in assets/contoh-desain, for slides planned before the import; null for an upload. */
  sourceKey: string | null
  styles: DesignStyleId[]
  /** cover, isi, cta, or single (Umum); null until analysed. */
  label: ReferenceLabel | null
  /** What the AI saw, in Indonesian. */
  note: string
  status: TemplateStatus
  error: string | null
  active: boolean
  createdAt: Date
  /** A signed Storage URL for the admin's grid; never logged. */
  url: string
}

/** A template a new post can follow. */
export interface PoolTemplate {
  id: string
  label: ReferenceLabel
}

export const isTemplateLabel = (value: unknown): value is ReferenceLabel =>
  typeof value === 'string' && Object.hasOwn(REFERENCE_LABELS, value)

/** The design styles among `value`, without repeats, in the styles' own order. */
export function cleanStyles(value: unknown): DesignStyleId[] {
  if (!Array.isArray(value)) return []
  const listed = new Set(
    value.filter((item): item is string => typeof item === 'string').map((item) => item.trim().toLowerCase()),
  )
  return DESIGN_STYLE_IDS.filter((id) => listed.has(id))
}

/** An active, analysed template of the bank, with every style it was filed under. */
export interface BankTemplate extends PoolTemplate {
  styles: DesignStyleId[]
  /** The import note, which names the source template of an imported one (see packIdOf). */
  note?: string
}

/** The template a role follows and the style it was taken from (the brand's, a fallback's, or any). */
export interface ChosenTemplate {
  id: string
  label: ReferenceLabel
  style: DesignStyleId
}

/**
 * One template per role for a new post of the given style: a cover, one inner template shared by every inner
 * slide, and a CTA. A role the style has no template for is borrowed from the nearest style (STYLE_FALLBACKS); then
 * an Umum template of the style or its fallbacks; then that role from any style. Null only for an empty bank.
 */
export function chooseRoleTemplates(bank: BankTemplate[], style: DesignStyleId, pick: Picker): Record<SlideRole, ChosenTemplate | null> {
  const chain = styleChain(style)
  const inChain = (label: ReferenceLabel): ChosenTemplate | null => {
    for (const candidate of chain) {
      const picked = pick(bank.filter((template) => template.label === label && template.styles.includes(candidate)))
      if (picked) return { id: picked.id, label, style: candidate }
    }
    return null
  }
  const anyStyle = (label: ReferenceLabel): ChosenTemplate | null => {
    const picked = pick(bank.filter((template) => template.label === label && template.styles.length > 0))
    return picked ? { id: picked.id, label, style: picked.styles[0] } : null
  }
  const general = inChain('single')
  const forRole = (label: SlideRole) => inChain(label) ?? general ?? anyStyle(label)
  return { cover: forRole('cover'), isi: forRole('isi'), cta: forRole('cta') }
}

/** A template set chosen as one design: the cover, inner and CTA slides of one source template. */
export interface TemplatePack {
  /** The source template's id (Canva's), so `pack:<id>` names it as a post's reference. */
  id: string
  style: DesignStyleId
  /** The source template's name, for search. */
  title: string
  templates: Record<SlideRole, string>
}

export const PACK_PREFIX = 'pack:'
const CANVA_PAGE = /canva\.com\/templates\/([A-Za-z0-9_-]{11})[-/]/

/** Whether a post's reference names a template pack. */
export const isPackReference = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(PACK_PREFIX) && isPackId(value.slice(PACK_PREFIX.length))

export const packReference = (id: string) => `${PACK_PREFIX}${id}`

/** The source template a bank template was cut from, from the link its import note keeps; null for an upload. */
export function packIdOf(note: string | undefined): string | null {
  return note ? CANVA_PAGE.exec(note)?.[1] ?? null : null
}

/** "Canva: <title> (<link>)" as written by the import, without the prefix and the link. */
function titleOf(note: string): string {
  return note.replace(/^Canva:\s*/, '').replace(/\s*\(https?:[^)]*\).*$/, '').trim()
}

/**
 * The bank's templates grouped by the source template they were cut from. Only complete sets count: a cover, an
 * inner slide and a CTA, so every slide of a post follows the same design. The first of each role is kept.
 */
export function groupPacks(bank: BankTemplate[]): TemplatePack[] {
  const packs = new Map<string, { style: DesignStyleId; title: string; templates: Partial<Record<SlideRole, string>> }>()
  for (const template of bank) {
    const id = packIdOf(template.note)
    const role = template.label
    if (!id || role === 'single' || template.styles.length === 0) continue
    const pack = packs.get(id) ?? { style: template.styles[0], title: titleOf(template.note ?? ''), templates: {} }
    pack.templates[role] ??= template.id
    packs.set(id, pack)
  }
  return [...packs].flatMap(([id, { style, title, templates }]) =>
    templates.cover && templates.isi && templates.cta
      ? [{ id, style, title, templates: { cover: templates.cover, isi: templates.isi, cta: templates.cta } }]
      : [],
  )
}

/** One of the owner's reference groups, as far as choosing a post's starting Acuan goes. */
export interface StartingGroup {
  id: string
  source: string
  slideCount: number
}

/**
 * The Acuan a new post starts with: one of the owner's own Instagram carousels, at random (a single photo shows no
 * layout); without one, the pack the owner picked in the showcase (`chosen`), else a random pack of the brand's
 * style or its nearest style; '' when there is none.
 */
export function startingReference(
  groups: StartingGroup[], packs: Pick<TemplatePack, 'id' | 'style'>[], style: DesignStyleId, pick: Picker, chosen = '',
): string {
  const own = pick(groups.filter((group) => group.source === 'instagram' && group.slideCount > 1))
  if (own) return own.id
  if (chosen && packs.some((pack) => pack.id === chosen)) return packReference(chosen)
  for (const candidate of styleChain(style)) {
    const pack = pick(packs.filter((item) => item.style === candidate))
    if (pack) return packReference(pack.id)
  }
  return ''
}

/** Each slide's template from one pack; a one-image post takes its cover. */
export const packTemplates = (pack: TemplatePack, roles: (SlideRole | null)[]): string[] =>
  roles.map((role) => pack.templates[role ?? 'cover'])

/** Each slide's template id from chooseRoleTemplates; a one-image post takes the cover's. */
export function planTemplates(bank: BankTemplate[], style: DesignStyleId, roles: (SlideRole | null)[], pick: Picker): (string | null)[] {
  const chosen = chooseRoleTemplates(bank, style, pick)
  return roles.map((role) => chosen[role ?? 'cover']?.id ?? null)
}

export type TemplateCoverage = { style: DesignStyleId; counts: Record<ReferenceLabel, number>; missing: SlideRole[] }[]

/** How many ready, active templates each style has per label, and which carousel roles it lacks (Admin › Template). */
export function templateCoverage(templates: Pick<DesignTemplate, 'styles' | 'label' | 'status' | 'active'>[]): TemplateCoverage {
  return DESIGN_STYLE_IDS.map((style) => {
    const counts = Object.fromEntries(Object.keys(REFERENCE_LABELS).map((label) => [label, 0])) as Record<ReferenceLabel, number>
    for (const template of templates) {
      if (template.status === 'ready' && template.active && template.label && template.styles.includes(style)) counts[template.label] += 1
    }
    const missing = (['cover', 'isi', 'cta'] as const).filter((role) => counts[role] === 0)
    return { style, counts, missing }
  })
}

/** The admin's correction of one template, from the edit form. */
export function parseTemplateEdit(
  fields: Record<string, unknown>,
  styles: unknown[], locale: Locale = 'id',
): { styles: DesignStyleId[]; label: ReferenceLabel } | { error: string } {
  const t = createTranslator({ locale, messages: locale === 'en' ? enMessages : idMessages, namespace: 'templateOptions' })

  const picked = DESIGN_STYLE_IDS.filter((id) => styles.includes(id))
  if (styles.some((style) => !isDesignStyle(style))) return { error: t('message1') }
  if (picked.length === 0) return { error: t('message2') }
  if (!isTemplateLabel(fields.label)) return { error: t('message3') }
  return { styles: picked, label: fields.label }
}
