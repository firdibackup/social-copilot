'use client'

import { useId, type ButtonHTMLAttributes, type ComponentType, type ReactNode } from 'react'

/** Small controls in the tokens and sizes of the carousel editor. */

export type IconType = ComponentType<{ size?: number | string; className?: string; 'aria-hidden'?: boolean | 'true' }>
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')
export const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
export const PRIMARY = cx('inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-deep disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500', FOCUS)
export const SECONDARY = cx('inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-hairline bg-white px-4 text-sm font-semibold text-ink hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-zinc-500', FOCUS)
export const FIELD = cx('w-full rounded-lg border border-hairline bg-white px-2 text-sm text-ink', FOCUS)
export const ALERT = 'rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800'

export function IconButton({ icon: Icon, label, keys, active, className, ...rest }: { icon: IconType; label: string; keys?: string; active?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} title={keys ? `${label} (${keys})` : label} aria-pressed={active}
      className={cx('inline-flex size-9 shrink-0 items-center justify-center rounded-lg disabled:opacity-35', active ? 'bg-accent-soft text-accent-deep' : 'text-ink hover:bg-zinc-100', FOCUS, className)} {...rest}>
      <Icon size={18} aria-hidden="true" />
    </button>
  )
}

/** One of a few: pressed buttons in one box. */
export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex gap-0.5 rounded-lg bg-zinc-100 p-0.5">
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={cx('min-h-8 min-w-0 flex-1 rounded-md px-1.5 py-1 text-xs font-medium', FOCUS, value === key ? 'bg-white text-ink shadow-[0_1px_2px_rgb(23_24_39/0.12)]' : 'text-ink-muted hover:text-ink')}>{text}</button>
      ))}
    </div>
  )
}

export function Slider({ label, value, min, max, step = 1, show, onChange, onDone }: { label: string; value: number; min: number; max: number; step?: number; show?: string; onChange: (value: number) => void; onDone?: () => void }) {
  const id = useId()
  return (
    <div>
      <div className="flex items-center justify-between text-xs"><label htmlFor={id} className="text-ink-muted">{label}</label><span className="font-medium text-ink tabular-nums">{show ?? value}</span></div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(event) => onChange(Number(event.target.value))} onPointerUp={onDone} onKeyUp={onDone} className={cx('mt-1 h-5 w-full accent-accent', FOCUS)} />
    </div>
  )
}

/** Seconds with one decimal; what is typed counts when the field is left or Enter is pressed. */
export function Seconds({ label, ms, min = 0, onChange }: { label: string; ms: number; min?: number; onChange: (ms: number) => void }) {
  const id = useId()
  const shown = (ms / 1000).toFixed(1)
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-ink-muted">{label}</label>
      <input key={shown} id={id} type="number" inputMode="decimal" step={0.1} min={min / 1000} defaultValue={shown} className={cx(FIELD, 'h-9')}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
        onBlur={(event) => { const next = Math.round(event.target.valueAsNumber * 1000); if (Number.isFinite(next) && event.target.value !== shown) onChange(Math.max(min, next)); else event.target.value = shown }} />
    </div>
  )
}

export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className={cx('flex min-h-8 w-full items-center justify-between gap-3 rounded-lg text-left text-sm text-ink', FOCUS)}>
      {label}
      <span className={cx('relative h-5 w-9 shrink-0 rounded-full', on ? 'bg-accent' : 'bg-zinc-400')}><span className={cx('absolute top-0.5 size-4 rounded-full bg-[#fff]', on ? 'left-[18px]' : 'left-0.5')} /></span>
    </button>
  )
}

export function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-xs text-ink-muted">{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)} className={cx(FIELD, 'h-9')}>{options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select>
    </div>
  )
}

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="flex min-h-9 items-center justify-between gap-3 text-sm text-ink">{label}
      <input type="color" value={value} onChange={(event) => onChange(event.target.value)} className={cx('h-9 w-12 cursor-pointer rounded-lg border border-hairline bg-white p-1', FOCUS)} />
    </label>
  )
}

/** One of a few, as small pills. */
export function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={cx('h-8 rounded-full border px-3 text-xs font-medium', FOCUS, value === key ? 'border-accent bg-accent-soft text-accent-deep' : 'border-hairline text-ink-muted hover:text-ink')}>{text}</button>
      ))}
    </div>
  )
}

interface SideProps<T extends string> { label: string; value: T | null; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }

/** Groups under each other beside a panel; on a phone a row above it. */
export function SideList<T extends string>({ label, value, options, onChange }: SideProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 overflow-x-auto px-4 pb-3 lg:sticky lg:top-0 lg:w-27 lg:shrink-0 lg:flex-col lg:gap-0.5 lg:px-2">
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={cx('h-8 shrink-0 truncate rounded-lg px-2.5 text-left text-[13px] font-medium', FOCUS, value === key ? 'bg-zinc-100 text-ink' : 'text-ink-muted hover:text-ink')}>{text}</button>
      ))}
    </div>
  )
}

/** A list of groups and what is in the chosen one. */
export function Sided<T extends string>({ children, ...list }: SideProps<T> & { children: ReactNode }) {
  return (
    <div className="lg:flex lg:items-start">
      <SideList {...list} />
      <div className="min-w-0 flex-1 space-y-4 px-4 pb-6 lg:pl-1">{children}</div>
    </div>
  )
}

const NOTE = { bad: 'bg-red-50 text-red-800', warn: 'bg-amber-50 text-amber-900', info: 'bg-zinc-100 text-ink' }
/** What the owner has to know or do here; `children` are its buttons. */
export function Note({ tone = 'info', icon: Icon, title, text, children }: { tone?: keyof typeof NOTE; icon?: IconType; title: string; text?: string; children?: ReactNode }) {
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={cx('rounded-xl p-3 text-sm', NOTE[tone])}>
      <p className="flex items-center gap-2 font-semibold">{Icon && <Icon size={16} className="shrink-0" aria-hidden="true" />}{title}</p>
      {text && <p className="mt-1 text-[13px]">{text}</p>}
      {children && <div className="mt-2.5 flex flex-wrap gap-2">{children}</div>}
    </div>
  )
}

export const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-3 border-b border-hairline px-4 py-4 last:border-0"><h3 className="text-[13px] font-semibold text-ink">{title}</h3>{children}</section>
)

export const ProgressBar = ({ label, percent: done }: { label: string; percent: number }) => (
  <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={done} className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
    <div className="h-full rounded-full bg-accent transition-[width] duration-500 motion-reduce:transition-none" style={{ width: `${done}%` }} />
  </div>
)

export const clock = (ms: number, tenths = false) => {
  const s = Math.max(0, ms) / 1000
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}${tenths ? `.${Math.floor((s * 10) % 10)}` : ''}`
}
export const percent = (share: number) => `${Math.round(share * 100)}%`
