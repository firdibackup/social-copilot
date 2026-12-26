'use client'

import { useTranslations } from 'next-intl'
import { cx, FOCUS } from './controls'
import { PANELS, useEditor } from './editor-context'
import { Inspector } from './inspector'
import { PanelBodies } from './left-panel'
import { Preview } from './preview'
import { TimelineView } from './timeline-view'
import { PANEL_ICONS } from './tool-rail'

/** The editor below 1024 px: one column, with the tools under the picture and the timeline. */
export function Compact() {
  const t = useTranslations('video')
  const { panel, openPanel, selectedId, locked } = useEditor()
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="h-[48dvh] shrink-0 [&>section]:h-full"><Preview /></div>
      <div className="h-64 shrink-0 [&>section]:h-full"><TimelineView /></div>
      <nav aria-label={t('editor.tools')} className="sticky top-0 z-10 flex shrink-0 overflow-x-auto border-y border-hairline bg-white">
        {PANELS.map((id) => {
          const Icon = PANEL_ICONS[id]
          return (
            <button key={id} type="button" aria-pressed={panel === id} disabled={locked} onClick={() => openPanel(id)}
              className={cx('flex h-14 min-w-18 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium', panel === id ? 'text-accent-deep' : 'text-ink-muted', FOCUS)}>
              <Icon size={20} aria-hidden="true" />{t(`panels.${id}`)}
            </button>
          )
        })}
      </nav>
      <div className={cx('bg-white', selectedId && 'order-last')}><PanelBodies /></div>
      <aside aria-label={t('editor.project')} inert={locked} className="border-t border-hairline bg-white"><Inspector /></aside>
    </div>
  )
}
