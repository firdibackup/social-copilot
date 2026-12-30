'use client'

import { Scissors } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { newId } from '@/lib/video/defaults'
import type { CaptionWord } from '@/lib/video/doc'
import { frameAtOrAfter } from '@/lib/video/engine/arrange'
import { cutOut, type Range } from '@/lib/video/engine/cut'
import { cx, FOCUS, SECONDARY } from './controls'
import { useEditor } from './editor-context'

/** The time of the words `from` to `to`, up to the next word when that one follows soon. */
function spanOf(words: readonly CaptionWord[], from: number, to: number): Range {
  const after = words[to + 1]?.startMs ?? Infinity
  return { fromMs: words[from].startMs, toMs: Math.max(words[to].endMs, Math.min(after, words[to].endMs + 200)) }
}

/** Cutting the video by its words: choose what is said, and it goes from the picture, the voice and the subtitles. */
export function WordsEditor() {
  const { doc, latest, edit, seek, pause, say, select, locked } = useEditor()
  const t = useTranslations('video.kanvas.words')
  const { words } = doc.captions
  const [chosen, setChosen] = useState<{ of: readonly CaptionWord[]; from: number; to: number } | null>(null)
  // Words that have changed since are not the ones that were chosen.
  const now = chosen?.of === words ? chosen : null
  const [first, last] = now ? [Math.min(now.from, now.to), Math.max(now.from, now.to)] : [-1, -1]
  if (!words.length) return null

  const press = (i: number, extend: boolean) => {
    pause()
    seek(frameAtOrAfter(words[i].startMs))
    // The second press makes it a passage; one inside a passage starts again.
    const grow = now && (extend || (now.from === now.to && now.from !== i))
    setChosen({ of: words, from: grow ? now.from : i, to: i })
  }
  const remove = () => {
    if (!now) return
    const range = spanOf(latest().captions.words, first, last)
    setChosen(null)
    select(null)
    edit((before) => cutOut(before, [range], newId))
    seek(frameAtOrAfter(range.fromMs))
    say(t('gone', { count: last - first + 1 }))
  }

  return (
    <div className="space-y-2">
      <p className="text-xs leading-relaxed text-ink-muted">{t('hint')}</p>
      <div role="group" aria-label={t('title')} className="max-h-64 overflow-y-auto rounded-lg border border-hairline p-2 text-sm leading-7">
        {words.map((word, i) => (
          <button key={`${word.startMs}-${i}`} type="button" aria-pressed={i >= first && i <= last} disabled={locked} onClick={(event) => press(i, event.shiftKey)}
            className={cx('rounded px-1 text-ink hover:bg-zinc-100', FOCUS, i >= first && i <= last && 'bg-accent text-white hover:bg-accent')}>{word.text}</button>
        ))}
      </div>
      <button type="button" disabled={!now || locked} onClick={remove} className={cx(SECONDARY, 'h-9 w-full')}><Scissors size={15} aria-hidden="true" />{t('remove', { count: now ? last - first + 1 : 0 })}</button>
    </div>
  )
}
