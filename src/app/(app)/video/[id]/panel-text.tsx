'use client'

import { Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useMemo } from 'react'
import type { Locale } from '@/i18n/locale-config'
import { emptyDoc, newText } from '@/lib/video/defaults'
import { drawFrame } from '@/lib/video/engine/draw'
import { inLanguage, TEXT_PRESETS, textFromPreset, type TextPreset } from '@/lib/video/presets'
import { addText } from './add-text'
import { cx, Group, PRIMARY } from './controls'
import { useEditor } from './editor-context'
import { TileButton, useDocFonts, useTileBackdrop } from './tiles'

const SIZE = [264, 168] as const
const LOOP_MS = 2200
const REST_MS = 1100

/** A preset alone on a dark tile, large enough to read. */
function sample(preset: TextPreset, locale: Locale) {
  const { style, enter, exit } = preset
  const scale = Math.min(2.6, Math.max(1.2, 0.11 / style.size))
  const item = newText(inLanguage(preset.sample, locale), 0, LOOP_MS, { style, enter, exit, width: 0.92 / scale, transform: { x: 0.5, y: 0.5, scale, rotation: 0, opacity: 1 } })
  return { ...emptyDoc(), background: '#27272a', texts: [{ ...item, id: preset.id }] }
}

/** Panel Teks (SPEK-UI 8.3): a new text, or a ready-made look for the selected one. */
export function TextPanel() {
  const { doc, playhead, edit, select, seek, selectedId, locale } = useEditor()
  const t = useTranslations('video.kanvas')
  const docs = useMemo(() => TEXT_PRESETS.map((preset) => sample(preset, locale)), [locale])
  const fonts = useDocFonts(docs)
  const { sources, clips } = useTileBackdrop(fonts, LOOP_MS)
  const chosen = doc.texts.find((item) => item.id === selectedId)
  const pick = (preset: TextPreset) => {
    if (!chosen) return addText({ playhead, edit, select, seek, locale }, preset)
    const { style, enter, exit } = textFromPreset(preset)
    edit((now) => ({ ...now, texts: now.texts.map((item) => item.id === chosen.id ? { ...item, style, enter, exit } : item) }))
  }
  return (
    <>
      <div className="px-4 pt-1 pb-3">
        <button type="button" className={cx(PRIMARY, 'w-full')} title={`${t('newText')} (T)`} onClick={() => addText({ playhead, edit, select, seek, locale }, TEXT_PRESETS[0])}><Plus size={16} aria-hidden="true" />{t('newText')}</button>
      </div>
      <Group title={t(chosen ? 'restyle' : 'addWith')}>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
          {TEXT_PRESETS.map((preset, index) => (
            <TileButton key={preset.id} size={SIZE} rest={REST_MS} loop={LOOP_MS} label={inLanguage(preset.name, locale)} title={inLanguage(preset.hint, locale)}
              draw={(ctx, ms) => drawFrame(ctx, { ...docs[index], clips }, ms, sources)} onClick={() => pick(preset)} />
          ))}
        </div>
      </Group>
    </>
  )
}
