'use client'

import { useTranslations } from 'next-intl'
import { AtSign, CalendarClock, LayoutGrid, Lightbulb, Sparkles, TrendingUp, type LucideIcon } from 'lucide-react'
import { MIMO_SHORTCUTS, type MimoShortcut } from '@/lib/chat-options'

const ICONS: Record<MimoShortcut, LucideIcon> = {
  pillar: LayoutGrid,
  weekIdeas: Lightbulb,
  learnAccount: AtSign,
  topContent: TrendingUp,
  moreLikeTop: Sparkles,
  scheduleWeek: CalendarClock,
}

/** A new conversation's starting points: each card asks Mimo for one job it can finish with its tools. */
export function MimoShortcuts({ onPick }: { onPick: (shortcut: MimoShortcut) => void }) {
  const t = useTranslations('mimo.chat.shortcuts')
  return (
    <section data-tour="mimo-saran" aria-label={t('label')} className="w-full">
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {MIMO_SHORTCUTS.map((shortcut) => {
          const Icon = ICONS[shortcut]
          return (
            <li key={shortcut}>
              <button
                type="button"
                onClick={() => onPick(shortcut)}
                className="group flex h-full min-h-11 w-full items-start gap-3 rounded-2xl border border-hairline bg-white p-4 text-left transition-[border-color,box-shadow] hover:border-zinc-300 hover:shadow-[0_2px_8px_rgba(23,24,39,0.06)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-ink transition-colors group-hover:bg-accent-soft group-hover:text-accent">
                  <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-ink">{t(`${shortcut}.title`)}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-ink-muted">{t(`${shortcut}.description`)}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
