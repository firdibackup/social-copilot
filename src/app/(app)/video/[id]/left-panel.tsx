'use client'

import { useTranslations } from 'next-intl'
import type { ComponentType } from 'react'
import { cx, SideList } from './controls'
import { PANELS, useEditor, type PanelId } from './editor-context'
import { MediaPanel } from './media-panel'
import { CaptionsPanel } from './panel-captions'
import { ComponentsPanel } from './panel-components'
import { CoverPanel } from './panel-cover'
import { EffectsPanel } from './panel-effects'
import { FiltersPanel } from './panel-filters'
import { MusicPanel } from './panel-music'
import { ScriptPanel } from './panel-script'
import { SfxPanel } from './panel-sfx'
import { ShapesPanel } from './panel-shapes'
import { TextPanel } from './panel-text'
import { TransitionsPanel } from './panel-transitions'
import { VoicePanel } from './panel-voice'
import { Whole, WholeOnly } from './use-focus'
import { ToolTabs } from './tool-rail'

const BODY: Record<PanelId, ComponentType> = {
  script: ScriptPanel, media: MediaPanel, text: TextPanel, shapes: ShapesPanel, components: ComponentsPanel, captions: CaptionsPanel, effects: EffectsPanel, transitions: TransitionsPanel, filters: FiltersPanel, voice: VoicePanel, music: MusicPanel, sfx: SfxPanel, cover: CoverPanel,
}
/** These stay alive behind another tool: an upload, a recording or a sentence being spoken goes on. */
const KEPT: readonly PanelId[] = ['script', 'media', 'captions', 'voice', 'music', 'sfx', 'cover']

/** What they make is spread over the whole video: the words that are read and the subtitles under them. */
const WHOLE: readonly PanelId[] = ['script', 'captions', 'voice']

/** The bodies of the panels, of which one shows. */
export function PanelBodies({ aside }: { aside?: boolean }) {
  const { panel, locked } = useEditor()
  return PANELS.filter((id) => id !== 'cover' || !aside).filter((id) => id === panel || KEPT.includes(id)).map((id) => {
    const Body = BODY[id]
    const body = WHOLE.includes(id) ? <WholeOnly><Body /></WholeOnly> : id === 'cover' ? <Whole><Body /></Whole> : <Body />
    return <div key={id} hidden={id !== panel} inert={locked} className={cx(locked && 'opacity-50')}>{body}</div>
  })
}

export function LeftPanel() {
  const t = useTranslations('video')
  const { panel, openPanel } = useEditor()
  const sound = panel === 'music' || panel === 'sfx' || panel === 'voice'
  return (
    <aside aria-label={t(`panels.${panel}`)} className="flex h-full flex-col overflow-hidden rounded-lg bg-white">
      <ToolTabs />
      <div className={cx('min-h-0 flex-1 overflow-y-auto pt-3', sound && 'flex items-start')}>
        {sound && <SideList label={t('panels.audio')} value={panel} options={(['music', 'sfx', 'voice'] as const).map((id) => [id, t(`panels.${id}`)] as const)} onChange={openPanel} />}
        <div className="min-w-0 flex-1"><PanelBodies aside /></div>
      </div>
    </aside>
  )
}
