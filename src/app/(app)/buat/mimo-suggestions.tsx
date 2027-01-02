'use client'

import { useTranslations } from 'next-intl'
import { useId, useState } from 'react'
import type { ChatTarget, ChatTurn } from '@/lib/buat-chat-options'
import { captionAsks, offeredOptions, SCRIPT_TOPICS, targetAsks, topicAsks, type MimoAsk, type ScriptTopic } from '@/lib/mimo-suggestions'
import type { ScriptSlide } from '@/lib/script-options'

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

interface MimoSuggestionsProps {
  mode: 'script' | 'post' | 'reel'
  slides: readonly ScriptSlide[]
  target: ChatTarget | null
  turns: readonly ChatTurn[]
  disabled: boolean
  onSend: (words: string) => void
}

/** What can be asked with one press. About the whole script they are sorted by topic, and only one topic is open. */
export function MimoSuggestions({ mode, slides, target, turns, disabled, onSend }: MimoSuggestionsProps) {
  const t = useTranslations('editor.mimoChat')
  const panel = useId()
  // What was opened or closed by hand holds until the next message; a running chat starts closed, to leave room for it.
  const [chosen, setChosen] = useState<{ at: number; topic: ScriptTopic | null } | null>(null)
  const open = chosen?.at === turns.length ? chosen.topic : turns.length === 0 ? 'opening' : null
  const options = mode === 'script' ? offeredOptions(turns) : []

  const asks = (list: MimoAsk[]) => list.map((ask) => ({ name: t(`ask.${ask}.name`), request: t(`ask.${ask}.request`) }))
  const chips = (list: { name: string; request: string }[]) => (
    <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-2">
      {list.map(({ name, request }) => (
        <li key={name}>
          <button type="button" disabled={disabled} title={request} onClick={() => onSend(request)}
            className={`min-h-11 w-full rounded-xl border border-hairline bg-white px-3 text-left text-[13px] leading-tight font-medium text-ink transition-colors hover:border-accent hover:bg-accent-soft disabled:opacity-50 lg:min-h-9 ${FOCUS}`}>{name}</button>
        </li>
      ))}
    </ul>
  )

  if (options.length > 0) {
    return (
      <div role="group" aria-label={t('ideas')}>
        {chips([...options.map((number) => { const use = t('options.use', { number }); return { name: use, request: use } }),
          { name: t('options.more'), request: t('options.moreRequest') }])}
      </div>
    )
  }
  if (mode !== 'script' || target) {
    return <div role="group" aria-label={t('ideas')}>{chips(asks(mode !== 'script' ? captionAsks(mode) : targetAsks(target!, slides)))}</div>
  }
  return (
    <div role="group" aria-label={t('ideas')} className="space-y-2">
      <div className="flex gap-0.5 rounded-xl bg-zinc-100 p-0.5">
        {SCRIPT_TOPICS.map((topic) => (
          <button key={topic} type="button" disabled={disabled} aria-expanded={open === topic} aria-controls={open === topic ? panel : undefined}
            onClick={() => setChosen({ at: turns.length, topic: open === topic ? null : topic })}
            className={`min-h-10 flex-auto rounded-[10px] px-1 text-xs font-medium transition-colors disabled:opacity-50 lg:min-h-8 ${FOCUS} ${open === topic ? 'bg-white text-ink shadow-xs' : 'text-ink-muted hover:text-ink'}`}>{t(`topics.${topic}`)}</button>
        ))}
      </div>
      {open && <div id={panel}>{chips(asks(topicAsks(open, slides)))}</div>}
    </div>
  )
}
