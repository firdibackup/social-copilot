'use client'

import { ChevronDown, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { BrandColor } from '@/lib/brand-options'
import type { ReferenceOption, ProductOption } from '@/lib/content-options'
import type { TextDensity } from '@/lib/density-options'

export const SMALL_BUTTON =
  'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors disabled:opacity-60'
export const PRIMARY = `${SMALL_BUTTON} bg-accent text-white hover:bg-accent-deep`
export const SECONDARY = `${SMALL_BUTTON} border border-hairline bg-paper text-ink hover:bg-zinc-50`
export const GHOST = `${SMALL_BUTTON} text-ink-muted hover:bg-zinc-100 hover:text-ink`

/** Where a card's buttons act, and how they ask Mimo something next. */
export interface CardContext {
  sessionId: string | null
  messageId: string
  /** Sends a message to Mimo, e.g. from Analisis yang dipilih. Null while an answer is on its way. */
  ask: ((text: string) => void) | null
  products: Pick<ProductOption, 'id' | 'label' | 'imageCount'>[]
  defaultDensity: TextDensity
  /** Brand › Referensi groups the bulk card can pin as the design. */
  references: ReferenceOption[]
  /** The brand as the bulk card's Desain panel shows it (loadMimoSupport). */
  brand: { colors: BrandColor[]; name: string; website: string | null; handle: string; instagram: string | null }
}

export const NUMBER = 'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent'

/** One thin frame for every tool's result: an icon, a label, then what the tool found. Folded: the label opens it. */
export function ToolResult({ icon: Icon, label, folded = false, children }: { icon: LucideIcon; label: ReactNode; folded?: boolean; children: ReactNode }) {
  if (folded) {
    return (
      <details className="group rounded-2xl border border-hairline bg-paper">
        <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-medium text-ink-muted hover:text-ink [&::-webkit-details-marker]:hidden">
          <Icon size={14} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">{label}</span>
          <ChevronDown size={14} className="ml-auto shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="border-t border-hairline px-4 py-3">{children}</div>
      </details>
    )
  }
  return (
    <section className="rounded-2xl border border-hairline bg-paper">
      <h3 className="flex items-center gap-2 border-b border-hairline px-4 py-2.5 text-xs font-medium text-ink-muted">
        <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
        <span className="min-w-0 truncate">{label}</span>
      </h3>
      <div className="px-4 py-3">{children}</div>
    </section>
  )
}

export const ErrorText = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="text-xs text-red-700">
    {children}
  </p>
)

export function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="mt-1 space-y-0.5 text-sm text-ink">
      {items.map((item) => (
        <li key={item} className="flex gap-2">
          <span className="text-accent" aria-hidden="true">
            •
          </span>
          <span>{item}</span>
        </li>
      ))}
    </ul>
  )
}
