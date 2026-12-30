'use client'

import { useTranslations } from 'next-intl'
import type { ComponentType } from 'react'
import { cx } from './controls'
import { PANELS, useEditor, type PanelId } from './editor-context'
import { MediaPanel } from './media-panel'
import { CaptionsPanel } from './panel-captions'
import { CoverPanel } from './panel-cover'
import { FiltersPanel } from './panel-filters'
import { MusicPanel } from './panel-music'
import { ScriptPanel } from './panel-script'
import { TextPanel } from './panel-text'
import { TransitionsPanel } from './panel-transitions'
import { VoicePanel } from './panel-voice'
import { ToolTabs } from './tool-rail'

const BODY: Record<PanelId, ComponentType> = {
  script: ScriptPanel, media: MediaPanel, text: TextPanel, captions: CaptionsPanel, transitions: TransitionsPanel, filters: FiltersPanel, voice: VoicePanel, music: MusicPanel, cover: CoverPanel,
}
/** These stay alive behind another tool: an upload, a recording or a sentence being spoken goes on. */
const KEPT: readonly PanelId[] = ['script', 'media', 'captions', 'voice', 'music', 'cover']

/** The bodies of the panels, of which one shows. */
export function PanelBodies() {
  const { panel, locked } = useEditor()
  return PANELS.filter((id) => id === panel || KEPT.includes(id)).map((id) => {
    const Body = BODY[id]
    return <div key={id} hidden={id !== panel} inert={locked} className={cx(locked && 'opacity-50')}><Body /></div>
  })
}

export function LeftPanel() {
  const t = useTranslations('video')
  const { panel } = useEditor()
  return (
    <aside aria-label={t(`panels.${panel}`)} className="flex w-[clamp(320px,31vw,500px)] shrink-0 flex-col border-r border-hairline bg-white">
      <ToolTabs />
      <div className="min-h-0 flex-1 overflow-y-auto pt-3"><PanelBodies /></div>
    </aside>
  )
}
