'use client'

import { useTranslations } from 'next-intl'
import { newText } from '@/lib/video/defaults'
import { TEXT_PRESETS, textFromPreset } from '@/lib/video/presets'
import { cx, FOCUS, Group } from './controls'
import { useEditor } from './editor-context'

/** Panel Teks: ready-made looks; a click puts one at the playhead. */
export function TextPanel() {
  const { playhead, edit, select, locale } = useEditor()
  const t = useTranslations('video')
  return (
    <Group title={t('textPanel.presets')}>
      <div className="grid grid-cols-2 gap-2">
        {TEXT_PRESETS.map((preset) => {
          const { style } = preset
          return (
            <button key={preset.id} type="button" className={cx('overflow-hidden rounded-lg border border-hairline text-left hover:border-zinc-400', FOCUS)}
              onClick={() => {
                const { y, ...look } = textFromPreset(preset)
                const item = newText(preset.sample, Math.round(playhead.get()), undefined, { ...look, transform: { x: 0.5, y, scale: 1, rotation: 0, opacity: 1 } })
                edit((doc) => ({ ...doc, texts: [...doc.texts, item] }))
                select(item.id)
              }}>
              <span aria-hidden="true" className="flex h-16 items-center justify-center bg-zinc-800 px-2 text-center text-base leading-tight"
                style={{ color: style.color, fontWeight: style.weight, textTransform: style.uppercase ? 'uppercase' : undefined }}>
                <span className="rounded px-1" style={{ backgroundColor: style.box?.color }}>{preset.sample}</span>
              </span>
              <span className="block px-2 py-1.5 text-xs font-medium text-ink">{locale === 'en' ? preset.en : preset.name}</span>
            </button>
          )
        })}
      </div>
    </Group>
  )
}
