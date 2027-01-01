'use client'

import { Search } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { memo, useState } from 'react'
import { emptyDoc, newClip } from '@/lib/video/defaults'
import { MAX_FX, type Media } from '@/lib/video/doc'
import { drawFrame } from '@/lib/video/engine/draw'
import { FX_GROUPS, FX_KINDS, type FxKind } from '@/lib/video/engine/fx/catalogue'
import type { DrawSources } from '@/lib/video/engine/sources'
import { mediaAssetIds } from '@/lib/video/nested'
import { cx, FIELD, SECONDARY, Sided } from './controls'
import { useEditor } from './editor-context'
import { FxList, useEffectsOf, withEffects } from './inspector-effects'
import { AddAdjust } from './add-adjust'
import { endGesture, gestureTag } from './inspector-parts'
import { TileButton, useClipAtPlayhead, useTileSources, useTurn } from './tiles'

const SIZE = [116, 116] as const
const LOOP_MS = 3000
const GREY: Media = { kind: 'color', color: '#6b7280' }
const GROUPS = Object.keys(FX_GROUPS) as (keyof typeof FX_GROUPS)[]
/** Half a negative is a grey picture, so that one starts whole. */
const startAmount = (kind: FxKind) => kind === 'invert' ? 1 : 0.5

/** One effect on the clip's own picture. Its first drawing builds a shader, so the tiles take turns. */
const FxTile = memo(function FxTile({ media, kind, name, on, sources, disabled, pick }: { media: Media; kind: FxKind; name: string; on: boolean; sources: DrawSources; disabled: boolean; pick: (kind: FxKind) => void }) {
  const ready = useTurn(kind)
  return (
    <TileButton size={SIZE} rest={700} loop={ready ? LOOP_MS : 0} label={name} aria-pressed={on} disabled={disabled} onClick={() => pick(kind)}
      draw={(ctx, ms) => drawFrame(ctx, { ...emptyDoc('1:1'), clips: [newClip(media, LOOP_MS, ready ? { effects: { fx: [{ kind, amount: startAmount(kind), speed: 1 }] } } : {})] }, ms, sources)} />
  )
}, (a, b) => a.on === b.on && a.name === b.name && a.disabled === b.disabled && a.sources === b.sources && a.kind === b.kind && a.media === b.media)

/** Panel Efek: put on the selected clip or layer, or on the clip under the playhead. */
export function EffectsPanel() {
  const { doc, files, edit, selectedId, say } = useEditor()
  const t = useTranslations('video')
  const [group, setGroup] = useState(GROUPS[0])
  const [query, setQuery] = useState('')
  const under = useClipAtPlayhead()
  const layers = [...doc.clips, ...doc.overlays]
  const item = layers.find((one) => one.id === selectedId) ?? doc.clips.find((one) => one.id === under)
  const { once } = useEffectsOf(item?.id ?? '')
  const beneath = doc.clips.find((one) => one.id === under)?.media
  const shownOn: Media = item?.media.kind === 'adjust' ? beneath ?? GREY : item?.media ?? GREY
  const sources = useTileSources(files, mediaAssetIds(shownOn))
  if (!item) return <div className="px-4 py-2"><p className="text-sm font-medium text-ink">{t('kanvas.noClips')}</p><p className="mt-1 text-sm text-ink-muted">{t('kanvas.noClipsHint')}</p></div>

  const list = item.effects?.fx ?? []
  const full = list.length >= MAX_FX
  const pick = (kind: FxKind) => {
    const on = list.some((one) => one.kind === kind)
    once(({ fx = [] }) => ({ fx: on ? fx.filter((one) => one.kind !== kind) : [...fx, { kind, amount: startAmount(kind), speed: 1 }].slice(0, MAX_FX) }))
  }
  const toAll = () => {
    endGesture()
    edit((now) => now.clips.reduce((next, clip) => withEffects(next, clip.id, () => ({ fx: list })), now), gestureTag('fxAll'))
    say(t('kanvas.fx.applied'))
  }
  const wanted = query.trim().length > 1 ? query.trim().toLowerCase() : ''
  const shown: readonly FxKind[] = wanted ? FX_KINDS.filter((kind) => `${t(`choices.fx.${kind}`)} ${kind}`.toLowerCase().includes(wanted)) : FX_GROUPS[group]
  const number = doc.clips.findIndex((one) => one.id === item.id) + 1
  return (
    <Sided label={t('kanvas.fx.group')} value={wanted ? null : group} options={GROUPS.map((key) => [key, t(`kanvas.fxGroups.${key}`)] as const)} onChange={(next) => { setQuery(''); setGroup(next) }}>
      <div className="relative">
        <Search size={15} aria-hidden="true" className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-muted" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('kanvas.fx.search', { count: FX_KINDS.length })} aria-label={t('kanvas.fx.search', { count: FX_KINDS.length })} className={cx(FIELD, 'pl-8')} />
      </div>
      <h3 className="text-[13px] font-semibold text-ink">{number ? t('kanvas.fx.onClip', { number }) : t(item.media.kind === 'adjust' ? 'komponen.onAdjust' : 'kanvas.fx.onLayer')}<span className="ml-1.5 font-normal text-ink-muted tabular-nums">{list.length}/{MAX_FX}</span></h3>
      <AddAdjust />
      {full && <p role="status" className="text-xs text-ink-muted">{t('kanvas.fx.full', { max: MAX_FX })}</p>}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2">
        {shown.map((kind) => {
          const on = list.some((one) => one.kind === kind)
          return <FxTile key={kind} media={shownOn} kind={kind} name={t(`choices.fx.${kind}`)} on={on} disabled={full && !on} sources={sources} pick={pick} />
        })}
      </div>
      {!shown.length && <p role="status" className="text-sm text-ink-muted">{t('kanvas.fx.nothing')}</p>}
      {list.length > 0 && <FxList item={item} />}
      {list.length > 0 && doc.clips.length > 1 && <button type="button" className={cx(SECONDARY, 'w-full')} onClick={toAll}>{t('kanvas.fx.toAll')}</button>}
    </Sided>
  )
}
