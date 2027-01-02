'use client'

import { BookOpenText, Image as Picture, Palette } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { ATTACHMENT_ROLES, type AttachmentRole } from '@/lib/attachment-options'

const ICONS = { show: Picture, design: Palette, read: BookOpenText }

/**
 * What an attached picture is for. Nothing is picked beforehand: a wrong guess could publish a price list or a chat.
 * `missed` counts the presses on the main button without an answer; each one brings the question back into sight.
 * A picture just attached brings it into sight too, for one that was pasted from further down the page.
 */
export function AttachmentQuestion({ role, missed, disabled, replaces = null, compact = false, onRole }: {
  role: AttachmentRole | null
  missed: number
  disabled: boolean
  /** The design picked by hand, which copying this picture would take the place of. */
  replaces?: string | null
  /** Only the names, e.g. above Mimo's box. */
  compact?: boolean
  onRole: (role: AttachmentRole) => void
}) {
  const t = useTranslations('editor.attach')
  const id = useId()
  const box = useRef<HTMLFieldSetElement>(null)
  // Presses from before this picture was attached are not about it.
  const [before] = useState(missed)
  const late = missed > before
  useEffect(() => {
    if (!late) return
    box.current?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    // The question, not its first answer: a ring around one answer looks like a choice made for the owner.
    box.current?.focus({ preventScroll: true })
  }, [late, missed])
  const arrive = useEffectEvent(() => { if (!role) box.current?.scrollIntoView({ block: 'nearest' }) })
  useEffect(() => arrive(), [])
  return (
    <fieldset ref={box} tabIndex={-1} disabled={disabled} className={`min-w-0 rounded-xl p-3 transition-shadow outline-none ${late && !role ? 'bg-accent-soft ring-2 ring-accent' : 'bg-zinc-50'}`}>
      <legend className="float-left mb-2 w-full text-sm font-semibold text-ink">{t(late && !role ? 'missed' : 'title')}</legend>
      {compact ? (
        <div className="clear-both flex flex-wrap gap-1.5">
          {ATTACHMENT_ROLES.map((value) => (
            <label key={value} className="flex min-h-10 cursor-pointer items-center rounded-full border border-hairline bg-white px-3 text-[13px] font-semibold text-ink transition-colors hover:border-accent/30 has-checked:border-accent has-checked:bg-accent-soft has-checked:text-accent-deep has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent has-disabled:cursor-default">
              <input type="radio" name={id} value={value} checked={role === value} onChange={() => onRole(value)} className="sr-only" />
              {t(`${value}.name`)}
            </label>
          ))}
        </div>
      ) : <div className="clear-both grid gap-2 sm:grid-cols-3">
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
                <span id={`${id}-${value}`} className="mt-0.5 block text-xs leading-4.5 text-pretty text-ink-muted">{value === 'design' && replaces ? t('replaces', { name: replaces }) : t(`${value}.hint`)}</span>
              </span>
            </label>
          )
        })}
      </div>}
    </fieldset>
  )
}
