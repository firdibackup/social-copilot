'use client'

import { Captions, FileText, GalleryVerticalEnd, Images, Mic, Music, SlidersHorizontal, SquareSplitHorizontal, Type } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cx, FOCUS, type IconType } from './controls'
import { PANELS, useEditor, type PanelId } from './editor-context'

export const PANEL_ICONS: Record<PanelId, IconType> = {
  script: FileText, media: Images, text: Type, captions: Captions, transitions: SquareSplitHorizontal, filters: SlidersHorizontal, voice: Mic, music: Music, cover: GalleryVerticalEnd,
}

/** The nine tools. Pressing the open one closes its panel and gives the canvas the room. */
export function ToolRail() {
  const t = useTranslations('video')
  const { panel, openPanel, locked } = useEditor()
  return (
    <nav aria-label={t('editor.tools')} className="flex w-18 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-hairline bg-white py-2">
      {PANELS.map((id) => {
        const Icon = PANEL_ICONS[id]
        return (
          <button key={id} type="button" aria-pressed={panel === id} disabled={locked} onClick={() => openPanel(panel === id ? null : id)}
            className={cx('flex h-13 w-15 shrink-0 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium disabled:opacity-40 [@media(max-height:800px)]:h-12', panel === id ? 'bg-accent-soft text-accent-deep' : 'text-ink-muted hover:bg-zinc-100 hover:text-ink', FOCUS)}>
            <Icon size={20} aria-hidden="true" />{t(`panels.${id}`)}
          </button>
        )
      })}
    </nav>
  )
}
