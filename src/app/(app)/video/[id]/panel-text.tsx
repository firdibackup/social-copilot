'use client'

import { useTranslations } from 'next-intl'
import { TEXT_PRESETS } from '@/lib/video/presets'
import { addText } from './add-text'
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
              onClick={() => addText({ playhead, edit, select }, preset)}>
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
