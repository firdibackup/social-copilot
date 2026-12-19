'use client'

import { useTranslations } from 'next-intl'
import { useId, type ReactNode } from 'react'
import { BUTTON_MAX_LENGTH, TEMPLATE_TEXT_MAX_LENGTH } from '@/lib/auto-dm-rules'

interface MessageEditorProps {
  /** Names the message for screen readers and above the bubble. */
  label: string
  text: string
  onText: (text: string) => void
  placeholder: string
  max?: number
  rows?: number
  textError?: string | null
  /** Buttons that come with the message and can't be edited here. */
  fixedButtons?: readonly string[]
  button?: { value: string; onChange: (value: string) => void; placeholder: string; error?: string | null }
  footer?: ReactNode
}

/** A DM the way it arrives: the text with its buttons attached underneath, all editable in place. */
export function MessageEditor({ label, text, onText, placeholder, max = TEMPLATE_TEXT_MAX_LENGTH, rows = 3, textError, fixedButtons = [], button, footer }: MessageEditorProps) {
  const t = useTranslations('inbox.autoDmFlow')
  const id = useId()
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={`${id}-teks`} className="text-sm font-medium text-zinc-900">
          {label}
        </label>
        <Count value={text.length} max={max} />
      </div>
      <div className={`overflow-hidden rounded-2xl border bg-zinc-50 ${textError || button?.error ? 'border-red-400' : 'border-zinc-200'}`}>
        <textarea
          id={`${id}-teks`}
          value={text}
          onChange={(event) => onText(event.target.value)}
          maxLength={max}
          rows={rows}
          placeholder={placeholder}
          aria-invalid={Boolean(textError)}
          aria-describedby={textError ? `${id}-teks-galat` : undefined}
          className="block field-sizing-content min-h-16 w-full resize-none border-0 bg-transparent px-3.5 py-2.5 text-base text-zinc-900 placeholder:text-zinc-500 focus-visible:bg-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent md:text-sm rounded-2xl"
        />
        {fixedButtons.map((title) => (
          <p key={title} className="border-t border-zinc-200 px-3 py-2.5 text-center text-sm font-semibold text-zinc-600">
            {title}
          </p>
        ))}
        {button && (
          <div className="relative border-t border-zinc-200">
            <input
              value={button.value}
              onChange={(event) => button.onChange(event.target.value)}
              maxLength={BUTTON_MAX_LENGTH}
              placeholder={button.placeholder}
              aria-label={t('buttonTextOf', { message: label })}
              aria-invalid={Boolean(button.error)}
              className="block h-11 w-full rounded-2xl border-0 bg-transparent px-14 text-center text-base font-semibold text-accent-deep placeholder:font-normal placeholder:text-zinc-500 focus-visible:bg-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent md:text-sm"
            />
            <span className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2">
              <Count value={button.value.length} max={BUTTON_MAX_LENGTH} />
            </span>
          </div>
        )}
      </div>
      <FieldError id={`${id}-teks-galat`}>{textError}</FieldError>
      <FieldError>{button?.error}</FieldError>
      {footer}
    </div>
  )
}

const Count = ({ value, max }: { value: number; max: number }) => (
  <span className="text-xs text-zinc-500 tabular-nums">
    {value}/{max}
  </span>
)

export function FieldError({ id, children }: { id?: string; children?: ReactNode }) {
  if (!children) return null
  return (
    <p id={id} className="text-sm text-red-700">
      {children}
    </p>
  )
}
