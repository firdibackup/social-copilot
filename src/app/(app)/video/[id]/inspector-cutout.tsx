'use client'

import { ImageOff, Undo2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { Clip, Overlay } from '@/lib/video/doc'
import { useEditor } from './editor-context'
import { Section } from './inspector-parts'
import { Tool } from './inspector-smart'

/** Takes the background away from a photo or a film, or brings it back. */
export function CutoutFields({ item }: { item: Clip | Overlay }) {
  const { files, cutouts, locked } = useEditor()
  const t = useTranslations('video.kanvas.cutout')
  if (item.media.kind !== 'image' && item.media.kind !== 'video') return null
  const file = files[item.media.assetId]
  if (!file) return null
  const percent = cutouts.busy[item.id]
  const busy = percent !== undefined
  const working = busy && (percent ? t('busy', { percent: Math.round(percent) }) : t('waiting'))
  return (
    <Section title={t('title')}>
      {file.cut
        ? <Tool icon={Undo2} label={working || t('restore')} busy={busy} disabled={locked} onClick={() => void cutouts.restore(item.id, file)} />
        : <Tool icon={ImageOff} label={working || t('start')} busy={busy} disabled={locked || file.status !== 'ready'} onClick={() => void cutouts.start(item, file)} />}
      <p className="text-xs leading-relaxed text-ink-muted">{file.cut ? t('isCut') : `${t('hint')}${item.media.kind === 'video' ? ` ${t('hintFilm')}` : ''}`}</p>
    </Section>
  )
}
