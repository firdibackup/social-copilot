'use client'

import { PanelLeftClose } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { ComponentType } from 'react'
import { cx, IconButton } from './controls'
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
  const { panel, openPanel } = useEditor()
  return (
    <aside aria-label={panel ? t(`panels.${panel}`) : undefined} hidden={!panel} className={cx('w-[280px] shrink-0 flex-col border-r border-hairline bg-white min-[1360px]:w-[300px]', panel && 'flex')}>
      <div className="flex h-13 shrink-0 items-center justify-between pr-2 pl-4">
        <h2 className="text-base font-semibold text-ink">{panel && t(`panels.${panel}`)}</h2>
        <IconButton icon={PanelLeftClose} label={t('editor.closePanel')} className="text-ink-muted" onClick={() => openPanel(null)} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto"><PanelBodies /></div>
    </aside>
  )
}
