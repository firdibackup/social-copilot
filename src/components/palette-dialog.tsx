'use client'

import { X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useId, useRef, useState } from 'react'
import { ALL_PALETTES, PALETTE_PRESETS, presetColors, type PalettePreset } from '@/lib/brand-presets'
import { PALETTE_GROUPS, type PaletteGroup } from '@/lib/palette-library'

type Filter = 'semua' | 'pilihan' | PaletteGroup
const FILTERS: readonly Filter[] = ['semua', 'pilihan', ...PALETTE_GROUPS]

/** A palette's name: the named ones from brand.json, a library one by its group and number ("Alami 3"). */
export function usePaletteName(): (preset: PalettePreset) => string {
  const tp = useTranslations('brand.palettes')
  const tl = useTranslations('brand.paletteLibrary')
  return (preset) => {
    const named = PALETTE_PRESETS.find((item) => item.id === preset.id)
    if (named) return tp(named.id)
    return tl('name', { group: preset.group ? tl(`groups.${preset.group}`) : '', number: preset.number ?? 0 })
  }
}

/** A palette as a button: its colours side by side, the name under them. Part of a radiogroup. */
export function PaletteOption({ preset, picked, disabled, onPick }: { preset: PalettePreset; picked: boolean; disabled?: boolean; onPick: () => void }) {
  const name = usePaletteName()
  return (
    <button type="button" role="radio" aria-checked={picked} disabled={disabled} onClick={onPick} className="group min-w-0 text-left disabled:cursor-not-allowed disabled:opacity-60">
      <span
        aria-hidden="true"
        className={`flex h-7 overflow-hidden rounded-lg outline-1 -outline-offset-1 outline-black/10 transition-shadow ${
          picked ? 'shadow-[0_0_0_2px_var(--color-accent)]' : 'group-hover:shadow-[0_0_0_2px_var(--color-hairline-strong,#d4d4d8)] group-focus-visible:shadow-[0_0_0_2px_var(--color-accent)]'
        }`}
      >
        {presetColors(preset).map((color) => (
          <span key={color.role} className="flex-1" style={{ background: color.hex }} />
        ))}
      </span>
      <span className={`mt-1 block truncate text-[10px] leading-tight ${picked ? 'font-semibold text-ink' : 'text-ink-muted'}`}>{name(preset)}</span>
    </button>
  )
}

/** "Lihat semua palet": every ready palette in a dialog, by group. Picking one closes it. */
export function PaletteDialog({ picked, onPick, disabled }: { picked: string | null; onPick: (preset: PalettePreset) => void; disabled?: boolean }) {
  const t = useTranslations('brand.paletteLibrary')
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<Filter>('semua')
  const shown = ALL_PALETTES.filter((preset) => filter === 'semua' || (filter === 'pilihan' ? !preset.group : preset.group === filter))
  const pick = (preset: PalettePreset) => {
    onPick(preset)
    dialog.current?.close()
  }
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setOpen(true)
          dialog.current?.showModal()
        }}
        className="min-h-10 w-full rounded-lg border border-hairline bg-white px-3 text-[13px] font-medium text-ink transition-colors hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {t('more', { count: ALL_PALETTES.length })}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onClose={() => setOpen(false)}
        className="m-auto w-[min(44rem,calc(100%-2rem))] rounded-2xl p-0 text-left outline-none backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]"
      >
        {open && (
          <div className="flex h-[min(85vh,46rem)] flex-col gap-3 p-5">
            <div className="flex shrink-0 items-start justify-between gap-3">
              <div>
                <h2 id={headingId} className="text-lg font-semibold text-ink">{t('title')}</h2>
                <p className="mt-1 text-sm text-ink-muted">{t('hint', { count: ALL_PALETTES.length })}</p>
              </div>
              <button
                type="button"
                onClick={() => dialog.current?.close()}
                aria-label={t('close')}
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div role="group" aria-label={t('filter')} className="-mx-1 flex shrink-0 gap-1.5 overflow-x-auto px-1 pb-1">
              {FILTERS.map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={filter === item}
                  onClick={() => setFilter(item)}
                  className={`min-h-9 shrink-0 rounded-full px-3 text-[13px] font-medium transition-colors ${
                    filter === item ? 'bg-ink text-white' : 'bg-zinc-100 text-ink-muted hover:bg-zinc-200'
                  }`}
                >
                  {t(`groups.${item}`)}
                </button>
              ))}
            </div>
            <div role="radiogroup" aria-labelledby={headingId} className="grid min-h-0 flex-1 grid-cols-3 content-start gap-3 overflow-y-auto p-0.5 pr-1 sm:grid-cols-5">
              {shown.map((preset) => (
                <PaletteOption key={preset.id} preset={preset} picked={picked === preset.id} onPick={() => pick(preset)} />
              ))}
            </div>
          </div>
        )}
      </dialog>
    </>
  )
}
