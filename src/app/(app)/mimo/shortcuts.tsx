'use client'

import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ArrowRight, CircleQuestionMark, Lightbulb, type LucideIcon } from 'lucide-react'
import type { MimoShortcut } from '@/lib/chat-options'

const GROUPS: { name: 'ideas' | 'ask'; icon: LucideIcon; items: MimoShortcut[] }[] = [
  { name: 'ideas', icon: Lightbulb, items: ['weekIdeas', 'moreLikeTop'] },
  { name: 'ask', icon: CircleQuestionMark, items: ['topContent', 'learnAccount', 'pillar', 'scheduleWeek'] },
]

interface MimoShortcutsProps {
  /** Whether this account may look at other accounts; without it that question isn't offered. */
  research: boolean
  onPick: (shortcut: MimoShortcut) => void
}

/** A new conversation's starting points: each card asks Mimo for one job it can finish with its tools. */
export function MimoShortcuts({ research, onPick }: MimoShortcutsProps) {
  const t = useTranslations('mimo.chat.shortcuts')
  return (
    <section data-tour="mimo-saran" aria-label={t('label')} className="w-full space-y-5">
      {GROUPS.map(({ name, icon: Icon, items }) => (
        <div key={name}>
          <h2 id={`mimo-${name}`} className="text-sm font-semibold text-ink">{t(`groups.${name}`)}</h2>
          <ul aria-labelledby={`mimo-${name}`} className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3">
            {items.filter((shortcut) => research || shortcut !== 'learnAccount').map((shortcut) => (
              <li key={shortcut}>
                <button
                  type="button"
                  onClick={() => onPick(shortcut)}
                  className="flex h-full min-h-[52px] w-full items-center gap-3 rounded-2xl border border-hairline bg-white px-4 py-2.5 text-left text-sm font-medium text-ink transition-colors hover:border-zinc-300 hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <Icon size={18} strokeWidth={1.75} className="shrink-0 text-accent" aria-hidden="true" />
                  {t(`${shortcut}.title`)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

/** For somebody who came here with a topic already: writing it down happens in Buat. */
export function StraightToCreate({ className = '' }: { className?: string }) {
  const t = useTranslations('mimo.chat')
  return (
    <p className={`flex flex-wrap items-center gap-x-1.5 text-sm text-ink-muted ${className}`}>
      {t('haveTopic')}
      <Link href="/buat" className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent hover:underline">
        {t('toCreate')}
        <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </p>
  )
}
