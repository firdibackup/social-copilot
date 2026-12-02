'use client'

import { useTranslations } from 'next-intl'
import { createContext, useContext } from 'react'

/** The brand kit's colours and the colours already in the design, offered under every colour picker. */
export const SwatchContext = createContext<{ brand: string[]; design: string[] }>({ brand: [], design: [] })

const LABEL = 'mb-1 block text-xs font-medium text-ink-muted'
const ROW_MAX = 8

/** A swatch with its hex opening the system colour picker, plus one-tap brand and design colours. */
export function ColorPick({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const t = useTranslations('editor.layerEditor')
  const { brand, design } = useContext(SwatchContext)
  const current = value.toUpperCase()
  const rows = [
    { name: t('brandColors'), colors: brand.slice(0, ROW_MAX) },
    { name: t('designColors'), colors: design.filter((color) => !brand.includes(color)).slice(0, ROW_MAX) },
  ].filter((row) => row.colors.length > 0)

  return (
    <div className="min-w-0">
      <span className={LABEL}>{label}</span>
      <label className="relative flex h-10 min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-hairline bg-white pr-2.5 pl-1.5 text-xs tabular-nums text-ink focus-within:border-accent hover:border-zinc-300">
        <span aria-hidden="true" className="size-6 shrink-0 rounded-md shadow-[inset_0_0_0_1px_rgba(23,24,39,0.15)]" style={{ background: value }} />
        <span className="truncate">{current}</span>
        <input type="color" aria-label={label} title={label} value={value.toLowerCase()}
          onChange={(event) => onChange(event.target.value.toUpperCase())}
          className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </label>
      {rows.map((row) => (
        <div key={row.name} role="group" aria-label={`${label}: ${row.name}`} className="mt-1.5 flex flex-wrap items-center gap-1">
          <span className="w-full text-[11px] text-ink-soft">{row.name}</span>
          {row.colors.map((color) => (
            <button key={color} type="button" aria-label={color} title={color} aria-pressed={color === current}
              onClick={() => onChange(color)}
              className={`size-6 rounded-md shadow-[inset_0_0_0_1px_rgba(23,24,39,0.15)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent pointer-coarse:size-9 ${
                color === current ? 'ring-2 ring-accent ring-offset-1' : ''}`}
              style={{ background: color }} />
          ))}
        </div>
      ))}
    </div>
  )
}
