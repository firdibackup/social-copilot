'use client'

import { useLocale, useTranslations } from 'next-intl'
import { Check, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { TEMPLATE_SETS, templateSet, type TemplateSet } from '@/content/templates'
import type { BrandTint } from '@/lib/template-brand'
import { ideaShape, SHAPE_SETS, type IdeaShape } from '@/lib/template-pick'
import { brandedPreview, TemplateThumb } from './template-picker'
import type { FillOwner } from '@/lib/template-fill'

/** How Buat draws a new carousel: a Carousely template filled from the script, or slides drawn by the AI. */
export type DesignMode = 'template' | 'ai'
/** "Biar AI pilih": the set follows the idea (template-pick). */
export const AUTO_TEMPLATE = 'auto'

export interface DesignChoice {
  mode: DesignMode
  /** A set's slug, or AUTO_TEMPLATE. */
  slug: string
  /** Keep the set's own colours instead of the brand's. */
  original: boolean
}

const CHOICE_KEY = 'carousely:desain'
const lastKey = (scope: string) => `carousely:template-terakhir:${scope}`
const pendingKey = (ideaId: string) => `carousely:template-tunda:${ideaId}`
/** A template waiting for its script is filled only if the script comes within this time. */
const PENDING_MS = 15 * 60_000

// localStorage as an external store: every editor and tab sees a change at once, and the server renders the default.
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}
function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Storage blocked: the choice lasts until the page closes.
  }
  for (const listener of listeners) listener()
}

function parseChoice(raw: string | null): DesignChoice {
  try {
    const value = JSON.parse(raw ?? 'null')
    const slug = typeof value?.slug === 'string' && (value.slug === AUTO_TEMPLATE || templateSet(value.slug)) ? value.slug : AUTO_TEMPLATE
    return { mode: value?.mode === 'ai' ? 'ai' : 'template', slug, original: value?.original === true }
  } catch {
    return { mode: 'template', slug: AUTO_TEMPLATE, original: false }
  }
}

/** The owner's last design choice, remembered in the browser; Template with Biar AI pilih at first. */
export function useDesignChoice(): [DesignChoice, (patch: Partial<DesignChoice>) => void] {
  const raw = useSyncExternalStore(subscribe, () => readStored(CHOICE_KEY), () => null)
  const choice = useMemo(() => parseChoice(raw), [raw])
  return [choice, (patch) => writeStored(CHOICE_KEY, JSON.stringify({ ...choice, ...patch }))]
}

/** The set the account's last template draft used, so the next Biar AI pilih can take the other of the pair. */
export function useLastTemplate(scope: string): string | null {
  return useSyncExternalStore(subscribe, () => readStored(lastKey(scope)), () => null)
}
export const rememberTemplate = (scope: string, slug: string) => writeStored(lastKey(scope), slug)

/** The set Buat uses: the owner's pick, or for Biar AI pilih the idea's shape (else the typed topic's). */
export function chosenTemplate(choice: DesignChoice, shape: IdeaShape | null, topic: string, last: string | null): TemplateSet {
  const picked = choice.slug === AUTO_TEMPLATE ? null : templateSet(choice.slug)
  if (picked) return picked
  const [first, second] = SHAPE_SETS[shape ?? ideaShape({ title: topic })]
  return templateSet(last === first ? second : first) ?? TEMPLATE_SETS[0]
}

/**
 * A template chosen before the idea had a script: kept for this tab while the AI writes the script, then filled.
 * Biar AI pilih is kept as such and picks once the script is in. sessionStorage, so it follows the page to the
 * script's draft and no other tab acts on it.
 */
export function holdTemplate(ideaId: string, slug: string) {
  try {
    window.sessionStorage.setItem(pendingKey(ideaId), JSON.stringify({ slug, at: Date.now() }))
  } catch {
    // Storage blocked: the owner presses Buat once more when the script is in.
  }
  for (const listener of listeners) listener()
}
const readHeld = (ideaId: string) => {
  try {
    return window.sessionStorage.getItem(pendingKey(ideaId))
  } catch {
    return null
  }
}
/** Whether a template waits for this idea's script in this tab (the page then asks the owner to stay). */
export function useHeldTemplate(ideaId: string | null): boolean {
  return useSyncExternalStore(subscribe, () => (ideaId ? readHeld(ideaId) !== null : false), () => false)
}

/** The held choice for this idea (a slug or AUTO_TEMPLATE), taken off the hold; null when none or too old. */
export function takeHeldTemplate(ideaId: string): string | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(pendingKey(ideaId)) ?? 'null')
    window.sessionStorage.removeItem(pendingKey(ideaId))
    const fresh = value && Date.now() - value.at < PENDING_MS && typeof value.slug === 'string'
    return fresh && (value.slug === AUTO_TEMPLATE || templateSet(value.slug)) ? value.slug : null
  } catch {
    return null
  }
}

const CARD = 'group relative min-w-0 text-left disabled:cursor-not-allowed disabled:opacity-60'
const RING = (on: boolean) =>
  `block rounded-lg transition-shadow ${on ? 'shadow-[0_0_0_2px_var(--color-accent)]' : 'group-hover:shadow-[0_0_0_2px_var(--color-hairline-strong,#d4d4d8)] group-focus-visible:shadow-[0_0_0_2px_var(--color-accent)]'}`

/**
 * Buat's Desain panel for a new carousel: Template Carousely (filled from the script, in the brand's colours) or
 * Desain AI (the Acuan panel, `acuan`). Picking a template only changes the preview; credits are spent on Buat.
 */
export function DesignPanel({ choice, onChange, tint, owner, suggested, acuan, disabled }: {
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
}) {
  const t = useTranslations('editor.design')
  const locale = useLocale() === 'en' ? 'en' : 'id'
  const shown = choice.original ? null : tint
  return (
    <div className="min-w-0 space-y-4">
      <h2 className="text-sm font-semibold text-ink">{t('title')}</h2>
      <div role="radiogroup" aria-label={t('title')} className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1">
        {(['template', 'ai'] as const).map((mode) => (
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
            <span className={`block text-[11px] ${choice.mode === mode && mode === 'template' ? 'text-accent' : 'text-ink-muted'}`}>{t(`${mode}.hint`)}</span>
          </button>
        ))}
      </div>

      {choice.mode === 'ai' ? (
        acuan
      ) : (
        <>
          {tint ? (
            <div className="space-y-2.5 text-sm text-ink">
              <p className="flex items-center justify-between gap-3">
                {t('brandColors')}
                <span className="flex gap-1" aria-hidden="true">
                  {[tint.utama, tint.aksen].map((hex, index) => (
                    <span key={index} className="size-4 rounded-full ring-1 ring-black/10" style={{ background: hex }} />
                  ))}
                </span>
              </p>
              <label className="flex cursor-pointer items-center justify-between gap-3">
                {t('original')}
                <input
                  type="checkbox"
                  role="switch"
                  checked={choice.original}
                  disabled={disabled}
                  onChange={(event) => onChange({ original: event.target.checked })}
                  className="size-4 accent-accent"
                />
              </label>
            </div>
          ) : (
            <p className="text-xs leading-relaxed text-ink-muted">
              {t('noColors')}{' '}
              <Link href="/brand" className="font-medium text-accent underline underline-offset-2">
                {t('brandLink')}
              </Link>
            </p>
          )}
          <p className="text-xs font-semibold text-ink">{t('pick')}</p>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" disabled={disabled} aria-pressed={choice.slug === AUTO_TEMPLATE} onClick={() => onChange({ slug: AUTO_TEMPLATE })} className={CARD}>
              <span className={`${RING(choice.slug === AUTO_TEMPLATE)} flex aspect-[4/5] flex-col justify-end gap-1 bg-gradient-to-br from-accent to-accent-deep p-3 text-white`}>
                <span className="flex items-center gap-1 text-sm font-semibold">
                  <Sparkles size={14} aria-hidden="true" />
                  {t('auto')}
                </span>
                <span className="text-[11px] leading-snug text-white/85">{t('autoNow', { name: suggested.name[locale] })}</span>
              </span>
              {choice.slug === AUTO_TEMPLATE && <Picked label={t('picked')} />}
              <span className="mt-1 block truncate text-xs text-ink-muted">{t('autoLabel')}</span>
            </button>
            {TEMPLATE_SETS.map((set) => (
              <button key={set.slug} type="button" disabled={disabled} aria-pressed={choice.slug === set.slug} onClick={() => onChange({ slug: set.slug })} className={CARD}>
                <span className={RING(choice.slug === set.slug)}>
                  <TemplateThumb doc={brandedPreview(set, { tint: shown, owner })} index={0} width={160} />
                </span>
                {choice.slug === set.slug && <Picked label={t('picked')} />}
                <span className="mt-1 block truncate text-xs text-ink-muted">{set.name[locale]}</span>
              </button>
            ))}
          </div>
        </>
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
