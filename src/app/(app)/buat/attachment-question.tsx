'use client'

import { BookOpenText, Image as Picture, Palette } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef } from 'react'
import { ATTACHMENT_ROLES, type AttachmentRole } from '@/lib/attachment-options'

const ICONS = { show: Picture, design: Palette, read: BookOpenText }

/**
 * What an attached picture is for. Nothing is picked beforehand: a wrong guess could publish a price list or a chat.
 * `missed` counts the presses on the main button without an answer; each one brings the question back into sight.
 */
export function AttachmentQuestion({ role, missed, disabled, onRole }: { role: AttachmentRole | null; missed: number; disabled: boolean; onRole: (role: AttachmentRole) => void }) {
  const t = useTranslations('editor.attach')
  const id = useId()
  const box = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    if (!missed) return
    box.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    // The question, not its first answer: a ring around one answer looks like a choice made for the owner.
    box.current?.focus({ preventScroll: true })
  }, [missed])
  return (
    <fieldset ref={box} tabIndex={-1} disabled={disabled} className={`min-w-0 rounded-xl p-3 transition-shadow outline-none ${missed && !role ? 'bg-accent-soft ring-2 ring-accent' : 'bg-zinc-50'}`}>
      <legend className="float-left mb-2 w-full text-sm font-semibold text-ink">{t(missed && !role ? 'missed' : 'title')}</legend>
      <div className="clear-both grid gap-2 sm:grid-cols-3">
        {ATTACHMENT_ROLES.map((value) => {
          const Icon = ICONS[value]
          return (
            <label key={value} className="relative flex cursor-pointer items-start gap-2.5 rounded-xl border border-hairline bg-white px-3 py-2.5 transition-colors hover:border-accent/30 has-checked:border-accent has-checked:ring-1 has-checked:ring-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent has-disabled:cursor-default sm:flex-col">
              <span className="flex shrink-0 items-center justify-between sm:w-full">
                <Icon size={18} className="text-accent" aria-hidden="true" />
                <input type="radio" name={id} value={value} checked={role === value} onChange={() => onRole(value)} aria-describedby={`${id}-${value}`} className="size-4 accent-accent max-sm:absolute max-sm:top-3 max-sm:right-3" />
              </span>
              <span className="min-w-0 max-sm:pr-6">
                <span className="block text-sm leading-5 font-semibold text-ink">{t(`${value}.name`)}</span>
                <span id={`${id}-${value}`} className="mt-0.5 block text-xs leading-4.5 text-pretty text-ink-muted">{t(`${value}.hint`)}</span>
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
