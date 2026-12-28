'use client'

import { SlidersHorizontal } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { emptyDoc } from '@/lib/video/defaults'
import { VIDEO_SIZES, type Look } from '@/lib/video/doc'
import { drawFrame } from '@/lib/video/engine/draw'
import { FILTERS } from '@/lib/video/validate'
import { cx, Group, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { endGesture, gestureTag, LookDials } from './inspector-parts'
import { TileButton, useClipAtPlayhead, useTileSources } from './tiles'

const WIDE = 150

/** Panel Filter (SPEK-UI 8.6): every look on the clip's own picture. */
export function FiltersPanel() {
  const { doc, files, edit, selectedId, say, locale } = useEditor()
  const [adjusting, setAdjusting] = useState(false)
  const t = useTranslations('video')
  const under = useClipAtPlayhead()
  const clip = doc.clips.find((one) => one.id === selectedId) ?? doc.clips.find((one) => one.id === under)
  const sources = useTileSources(files, clip && clip.media.kind !== 'color' ? [clip.media.assetId] : [])
  if (!clip) return <div className="px-4 py-2"><p className="text-sm font-medium text-ink">{t('kanvas.noClips')}</p><p className="mt-1 text-sm text-ink-muted">{t('kanvas.noClipsHint')}</p></div>
  if (clip.media.kind === 'color') return <p className="px-4 py-2 text-sm text-ink-muted">{t('kanvas.filterColorClip')}</p>
  const { width, height } = VIDEO_SIZES[doc.ratio]
  const size = [WIDE, Math.round(Math.min(188, (WIDE * height) / width))] as const
  const put = (filter: Look['filter']) => { endGesture(); edit((now) => ({ ...now, clips: now.clips.map((one) => one.id === clip.id ? { ...one, look: { ...one.look, filter } } : one) }), gestureTag('filter')) }
  // The filter and colour, not the blur: that one belongs to the clip it was set on.
  const toAll = () => {
    const { filter, brightness, contrast, saturation } = clip.look
    endGesture()
    edit((now) => ({ ...now, clips: now.clips.map((one) => ({ ...one, look: { ...one.look, filter, brightness, contrast, saturation } })) }), gestureTag('filterAll'))
    say(t('kanvas.filterApplied'))
  }
  return (
    <Group title={t('timeline.clip', { number: doc.clips.indexOf(clip) + 1, seconds: (clip.durationMs / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}>
      <div className="grid grid-cols-2 gap-2">
        {FILTERS.map((filter) => (
          <TileButton key={filter} size={size} label={t(`choices.filter.${filter}`)} aria-pressed={clip.look.filter === filter} onClick={() => put(filter)}
            draw={(ctx) => drawFrame(ctx, { ...emptyDoc(doc.ratio), background: doc.background, clips: [{ ...clip, motion: 'none', look: { ...clip.look, filter } }] }, 0, sources)} />
        ))}
      </div>
      <button type="button" className={cx(SECONDARY, 'w-full')} onClick={toAll}>{t('kanvas.filterAll')}</button>
      <button type="button" className={cx(SECONDARY, 'w-full')} aria-expanded={adjusting} onClick={() => setAdjusting(!adjusting)}><SlidersHorizontal size={15} aria-hidden="true" />{t('kanvas.adjustColour')}</button>
      {adjusting && <LookDials look={clip.look} change={(look, tag) => edit((now) => ({ ...now, clips: now.clips.map((one) => one.id === clip.id ? { ...one, look } : one) }), `${clip.id}:${tag}`)} />}
    </Group>
  )
}
