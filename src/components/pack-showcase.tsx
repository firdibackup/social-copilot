'use client'

import { useTranslations } from 'next-intl'
import { Check } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { MediaImage } from '@/components/media-image'
import { DESIGN_STYLE_IDS, type DesignStyleId } from '@/lib/design-styles'
import type { TemplatePack } from '@/lib/template-options'

type Pack = TemplatePack & { urls: Record<'cover' | 'isi' | 'cta', string> }

export interface ShowcaseChoice {
  designStyle: DesignStyleId
  /** The pack's id, or '' when only the style was chosen. */
  templatePack: string
}

interface PackShowcaseProps {
  designStyle: DesignStyleId | ''
  templatePack: string
  onChange: (choice: ShowcaseChoice) => void
}

async function fetchPacks(): Promise<Pack[]> {
  const response = await fetch('/api/templates/packs', { cache: 'no-store' })
  if (!response.ok || response.redirected) throw new Error('templates_unavailable')
  return response.json()
}

/**
 * The design showcase of onboarding and Brand: the eight styles, and under the one shown, Carousely's template
 * packs (a cover, an inner slide and a CTA of one design). Picking a pack picks its style too; a style alone is
 * enough when none of its packs fits.
 */
export function PackShowcase({ designStyle, templatePack, onChange }: PackShowcaseProps) {
  const t = useTranslations('common.design')
  const [packs, setPacks] = useState<Pack[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [viewed, setViewed] = useState<DesignStyleId | null>(null)
  const shown = viewed ?? (designStyle || 'minimalis')
  const load = useCallback(() => fetchPacks().then((next) => { setPacks(next); setFailed(false) }, () => setFailed(true)), [])
  useEffect(() => {
    fetchPacks().then((next) => setPacks(next), () => setFailed(true))
  }, [])
  const ofStyle = (packs ?? []).filter((pack) => pack.style === shown)

  return (
    <div className="@container space-y-4">
      {/* The Brand tour's style step points at the styles: the packs below can be taller than the screen. */}
      <div data-tour="brand-gaya" role="radiogroup" aria-label={t('showcase.styles')} className="flex flex-wrap gap-2">
        {DESIGN_STYLE_IDS.map((id) => {
          const selected = designStyle === id
          return (
            <button key={id} type="button" role="radio" aria-checked={selected}
              onClick={() => {
                setViewed(id)
                // The style is the answer; a pack picked under another style no longer fits it.
                onChange({ designStyle: id, templatePack: selected ? templatePack : '' })
              }}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors ${
                selected ? 'border-accent bg-accent-soft/40 text-ink' : shown === id ? 'border-zinc-400 text-ink' : 'border-hairline text-ink-muted hover:border-zinc-300'
              }`}>
              {selected && <Check size={14} className="text-accent" aria-hidden="true" />}
              {t(`styles.${id}.label`)}
            </button>
          )
        })}
      </div>
      <p className="text-sm text-ink-muted">
        {t(`styles.${shown}.summary`)} {t('suits', { suits: t(`styles.${shown}.suits`) })}
      </p>
      {failed && (
        <p role="alert" className="text-sm text-red-700">
          {t('showcase.failed')}{' '}
          <button type="button" onClick={() => void load()} className="underline">{t('showcase.retry')}</button>
        </p>
      )}
      {!packs && !failed && <div className="grid grid-cols-2 gap-3 @md:grid-cols-3 @3xl:grid-cols-5" aria-busy="true">{[0, 1, 2].map((key) => <span key={key} className="aspect-[4/5] animate-pulse rounded-xl bg-zinc-100" />)}</div>}
      {packs && (
        <div role="radiogroup" aria-label={t('showcase.packs', { style: t(`styles.${shown}.label`) })} className="grid grid-cols-2 gap-3 @md:grid-cols-3 @3xl:grid-cols-5">
          {ofStyle.map((pack) => {
            const selected = templatePack === pack.id
            return (
              <button key={pack.id} type="button" role="radio" aria-checked={selected} title={pack.title}
                onClick={() => onChange({ designStyle: pack.style, templatePack: pack.id })}
                className={`group relative overflow-hidden rounded-xl border-2 bg-white text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  selected ? 'border-accent' : 'border-hairline hover:border-zinc-300'
                }`}>
                <MediaImage src={pack.urls.cover} alt={pack.title} className="aspect-[4/5] w-full bg-zinc-100 object-cover" />
                <span className="absolute right-1.5 bottom-1.5 flex gap-1">
                  <MediaImage src={pack.urls.isi} className="h-12 w-10 rounded border border-white bg-zinc-100 object-cover shadow-sm" />
                  <MediaImage src={pack.urls.cta} className="h-12 w-10 rounded border border-white bg-zinc-100 object-cover shadow-sm" />
                </span>
                {selected && <Check size={18} aria-hidden="true" className="absolute top-2 right-2 rounded-full bg-accent p-0.5 text-white" />}
              </button>
            )
          })}
          {ofStyle.length === 0 && <p className="col-span-full text-sm text-ink-muted">{t('showcase.empty')}</p>}
        </div>
      )}
    </div>
  )
}
