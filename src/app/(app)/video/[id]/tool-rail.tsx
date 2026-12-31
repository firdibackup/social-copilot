'use client'

import { AudioWaveform, Captions, Component, FileText, GalleryVerticalEnd, Images, Mic, Music, Shapes, SlidersHorizontal, Sparkles, SquareSplitHorizontal, Type, WandSparkles } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { cx, FOCUS, type IconType } from './controls'
import { PANELS, useEditor, type PanelId } from './editor-context'

/** What a laptop shows as tabs: music, sound effects and voice share one, the cover is in the right panel. */
const TABS = PANELS.filter((id) => id !== 'sfx' && id !== 'voice' && id !== 'cover')

export const PANEL_ICONS: Record<PanelId, IconType> = {
  script: FileText, media: Images, text: Type, shapes: Shapes, components: Component, captions: Captions, effects: WandSparkles, transitions: SquareSplitHorizontal, filters: SlidersHorizontal, voice: Mic, music: Music, sfx: AudioWaveform, cover: GalleryVerticalEnd,
}

/** The tools along the top of the left panel, of which one is always open. */
export function ToolTabs() {
  const t = useTranslations('video')
  const { panel, openPanel, locked } = useEditor()
  return (
    <nav aria-label={t('editor.tools')} className="flex shrink-0 overflow-x-auto border-b border-hairline px-1 [scrollbar-width:none]">
      {TABS.map((id) => {
        const Icon = id === 'script' ? Sparkles : PANEL_ICONS[id]
        const on = panel === id || (id === 'music' && (panel === 'sfx' || panel === 'voice'))
        return (
          <button key={id} type="button" aria-pressed={on} disabled={locked} onClick={() => openPanel(id)}
            className={cx('flex h-14 min-w-max flex-auto shrink-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-[11px] font-medium whitespace-nowrap disabled:opacity-40', on ? 'text-accent-deep' : 'text-ink-muted hover:text-ink', FOCUS, 'focus-visible:-outline-offset-2')}>
            <Icon size={19} aria-hidden="true" />{t(`panels.${id === 'music' ? 'audio' : id === 'script' ? 'agent' : id}`)}
          </button>
        )
      })}
    </nav>
  )
}
