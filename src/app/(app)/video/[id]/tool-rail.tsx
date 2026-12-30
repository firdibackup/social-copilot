'use client'

import { Captions, FileText, GalleryVerticalEnd, Images, Mic, Music, SlidersHorizontal, SquareSplitHorizontal, Type } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cx, FOCUS, type IconType } from './controls'
import { PANELS, useEditor, type PanelId } from './editor-context'

export const PANEL_ICONS: Record<PanelId, IconType> = {
  script: FileText, media: Images, text: Type, captions: Captions, transitions: SquareSplitHorizontal, filters: SlidersHorizontal, voice: Mic, music: Music, cover: GalleryVerticalEnd,
}

/** The tools along the top of the left panel, of which one is always open. */
export function ToolTabs() {
  const t = useTranslations('video')
  const { panel, openPanel, locked } = useEditor()
  return (
    <nav aria-label={t('editor.tools')} className="flex shrink-0 overflow-x-auto border-b border-hairline px-1.5 [scrollbar-width:none]">
      {PANELS.map((id) => {
        const Icon = PANEL_ICONS[id]
        return (
          <button key={id} type="button" aria-pressed={panel === id} disabled={locked} onClick={() => openPanel(id)}
            className={cx('flex h-14 min-w-12 flex-1 shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[11px] font-medium whitespace-nowrap disabled:opacity-40', panel === id ? 'text-accent-deep' : 'text-ink-muted hover:text-ink', FOCUS, 'focus-visible:-outline-offset-2')}>
            <Icon size={19} aria-hidden="true" />{t(`panels.${id}`)}
          </button>
        )
      })}
    </nav>
  )
}
