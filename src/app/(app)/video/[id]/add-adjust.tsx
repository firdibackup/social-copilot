'use client'

import { Layers } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { newOverlay } from '@/lib/video/defaults'
import { DOC_LIMITS } from '@/lib/video/validate'
import { cx, SECONDARY } from './controls'
import { useEditor } from './editor-context'

/** One more adjustment layer: a filter and effects over everything under it, for as long as it lasts. */
export function AddAdjust() {
  const { latest, playhead, total, edit, select, say, locked } = useEditor()
  const t = useTranslations('video')
  const add = () => {
    const now = latest()
    if (now.overlays.length >= DOC_LIMITS.overlays) return say(t('komponen.problem.full'), 'bad')
    const startMs = Math.max(0, Math.min(Math.round(playhead.get()), total - 1000))
    const item = newOverlay({ kind: 'adjust' }, startMs, Math.max(1000, Math.min(5000, total - startMs)), { width: 1, height: 1, radius: 0, enter: 'none', exit: 'none' })
    edit((before) => ({ ...before, overlays: [...before.overlays, item] }))
    select(item.id)
    say(t('komponen.adjustAdded'))
  }
  return <button type="button" disabled={locked || !total} onClick={add} title={t('komponen.adjustHint')} className={cx(SECONDARY, 'h-9 w-full')}><Layers size={15} aria-hidden="true" />{t('komponen.addAdjust')}</button>
}
