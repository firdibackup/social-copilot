'use client'

import { useTranslations } from 'next-intl'
import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'
import type { StepId } from './flow'

interface StepCardProps {
  id: StepId
  number: number
  title: string
  open: boolean
  onToggleOpen: () => void
  /** Optional steps have a switch in their header. */
  on?: boolean
  onSwitch?: (on: boolean) => void
  /** What the step does, read from its own fields, while it is closed. */
  summary: ReactNode
  /** What happens instead while the step is off. */
  offText?: string
  status?: { text: string; tone: 'missing' | 'error' | 'new' } | null
  /** The phone preview is at this step. */
  playing: boolean
  children: ReactNode
}

const STATUS_CLASS = {
  missing: 'bg-zinc-100 text-zinc-600',
  error: 'bg-red-50 text-red-700',
  new: 'bg-lavender text-accent-deep',
}

/** One step of the flow: its switch in place, a readable summary while closed, its fields while open. */
export function StepCard({ id, number, title, open, onToggleOpen, on = true, onSwitch, summary, offText, status, playing, children }: StepCardProps) {
  const t = useTranslations('inbox.autoDmFlow')
  const border = status?.tone === 'error' ? 'border-red-300' : open ? 'border-zinc-300' : 'border-zinc-200'
  return (
    <section
      id={`langkah-${id}`}
      aria-label={title}
      className={`scroll-mt-4 rounded-xl border transition-shadow duration-200 ${on ? `bg-white ${border}` : 'border-dashed border-zinc-300 bg-zinc-50'} ${playing ? 'ring-2 ring-accent ring-offset-2' : ''}`}
    >
      <div className={`group relative flex items-start gap-3 p-4 ${on && !open ? 'rounded-xl hover:bg-zinc-50' : ''}`}>
        <span
          aria-hidden="true"
          className={`grid size-8 shrink-0 place-items-center rounded-lg text-sm font-semibold tabular-nums ${on ? 'bg-lavender text-accent-deep' : 'bg-zinc-100 text-zinc-500'}`}
        >
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className={`text-[15px] font-semibold ${on ? 'text-zinc-900' : 'text-zinc-600'}`}>
              {on ? (
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`isi-${id}`}
                  onClick={onToggleOpen}
                  className="cursor-pointer text-left after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-accent"
                >
                  {title}
                </button>
              ) : (
                title
              )}
            </h2>
            {onSwitch && <span className="text-xs text-zinc-500">{t('optional')}</span>}
            {on && status && <span className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${STATUS_CLASS[status.tone]}`}>{status.text}</span>}
          </div>
          {!on && <p className="mt-0.5 text-sm text-zinc-600">{offText}</p>}
          {on && !open && <div className="mt-1 text-sm text-zinc-600">{summary}</div>}
        </div>
        {onSwitch && <Switch checked={on} onChange={onSwitch} label={t('switchLabel', { step: title })} />}
        {on && (
          <ChevronDown
            size={18}
            aria-hidden="true"
            className={`mt-[7px] shrink-0 text-zinc-400 transition-transform duration-200 group-hover:text-zinc-700 ${open ? 'rotate-180' : ''}`}
          />
        )}
      </div>
      {on && open && (
        <div id={`isi-${id}`} className="space-y-5 px-4 pb-4">
          {children}
        </div>
      )}
    </section>
  )
}

/** The app's switch (pengaturan/story-toggle.tsx) with a 44 px hit area. */
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="group/switch relative z-10 -mx-2.5 -my-1.5 grid size-11 shrink-0 cursor-pointer place-items-center self-start rounded-lg focus-visible:outline-none"
      style={{ width: 60 }}
    >
      <span className={`relative h-6 w-10 rounded-full transition-colors group-focus-visible/switch:outline-2 group-focus-visible/switch:outline-offset-2 group-focus-visible/switch:outline-accent ${checked ? 'bg-accent' : 'bg-zinc-300'}`}>
        <span className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : ''}`} />
      </span>
    </button>
  )
}

/** The line into the next step, saying when the person gets there. It runs through the number tiles. */
export function Connector({ children }: { children: ReactNode }) {
  return (
    <div className="relative ml-[31px] flex h-10 items-center border-l-2 border-zinc-300 pl-4 text-xs text-zinc-500">
      <ChevronDown size={14} strokeWidth={2.5} aria-hidden="true" className="absolute -bottom-[3px] -left-[8px] text-zinc-400" />
      {children}
    </div>
  )
}
