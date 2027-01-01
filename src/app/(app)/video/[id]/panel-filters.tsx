'use client'

import { Search, SlidersHorizontal } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { memo, useState } from 'react'
import { emptyDoc, newClip } from '@/lib/video/defaults'
import type { Clip, Look, Media, Overlay } from '@/lib/video/doc'
import { drawFrame } from '@/lib/video/engine/draw'
import { GRADE_GROUPS, RECIPES } from '@/lib/video/engine/grade-recipes'
import type { DrawSources } from '@/lib/video/engine/sources'
import { mediaAssetIds } from '@/lib/video/nested'
import { inLanguage } from '@/lib/video/presets'
import { FILTERS } from '@/lib/video/validate'
import { cx, FIELD, SECONDARY, Sided } from './controls'
import { useEditor } from './editor-context'
import { Dial, endGesture, gestureTag, LookDials } from './inspector-parts'
import { TileButton, useClipAtPlayhead, useTileSources } from './tiles'

const SIZE = [116, 116] as const
const GREY: Media = { kind: 'color', color: '#6b7280' }
const GROUPS = ['basic', ...GRADE_GROUPS] as const
type Choice = Pick<Look, 'filter' | 'grade'>
const sameChoice = (a: Choice, b: Choice) => a.filter === b.filter && a.grade?.id === b.grade?.id

/** One look on the clip's own picture. Drawn again only for another picture, not while a slider moves. */
const LookTile = memo(function LookTile({ clip, media, choice, name, on, sources, pick }: { clip: Clip | Overlay; media: Media; choice: Choice; name: string; on: boolean; sources: DrawSources; pick: (choice: Choice) => void }) {
  return (
    <TileButton size={SIZE} label={name} aria-pressed={on} onClick={() => pick(choice)}
      draw={(ctx) => drawFrame(ctx, { ...emptyDoc('1:1'), clips: [newClip(media, 1000, { ...('fit' in clip && { fit: clip.fit, focus: clip.focus, zoom: clip.zoom, flipX: clip.flipX, flipY: clip.flipY }), look: { ...clip.look, ...choice } })] }, 0, sources)} />
  )
}, (a, b) => a.on === b.on && a.name === b.name && a.sources === b.sources && a.clip.id === b.clip.id && a.media === b.media && sameChoice(a.choice, b.choice))

/** Panel Filter: the ready colour looks by group, found by name, on the clip's own picture. */
export function FiltersPanel() {
  const { doc, files, edit, selectedId, say, locale } = useEditor()
  const t = useTranslations('video')
  const [adjusting, setAdjusting] = useState(false)
  const [query, setQuery] = useState('')
  const under = useClipAtPlayhead()
  const beneath = doc.clips.find((one) => one.id === under)
  const clip = [...doc.clips, ...doc.overlays].find((one) => one.id === selectedId) ?? beneath
  const shownOn = clip?.media.kind === 'adjust' ? beneath?.media ?? GREY : clip?.media ?? GREY
  const [group, setGroup] = useState<(typeof GROUPS)[number]>(() => RECIPES.find((one) => one.id === clip?.look.grade?.id)?.group ?? 'basic')
  const sources = useTileSources(files, mediaAssetIds(shownOn))
  if (!clip) return <div className="px-4 py-2"><p className="text-sm font-medium text-ink">{t('kanvas.noClips')}</p><p className="mt-1 text-sm text-ink-muted">{t('kanvas.noClipsHint')}</p></div>
  if (clip.media.kind === 'color') return <p className="px-4 py-2 text-sm text-ink-muted">{t('kanvas.filterColorClip')}</p>

  const { id: clipId, look } = clip
  const put = (change: Partial<Look>, tag: string) => {
    const set = <T extends Clip | Overlay>(one: T): T => (one.id === clipId ? { ...one, look: { ...one.look, ...change } } : one)
    edit((now) => ({ ...now, clips: now.clips.map(set), overlays: now.overlays.map(set) }), tag)
  }
  const pick = (choice: Choice) => { endGesture(); put(choice, gestureTag('filter')) }
  // The filter and colour, not the blur: that one belongs to the clip it was set on.
  const toAll = () => {
    const { filter, brightness, contrast, saturation, grade } = look
    endGesture()
    edit((now) => ({ ...now, clips: now.clips.map((one) => ({ ...one, look: { ...one.look, filter, brightness, contrast, saturation, grade } })) }), gestureTag('filterAll'))
    say(t('kanvas.filterApplied'))
  }
  const amount = look.grade?.amount ?? 100
  const all = [
    ...FILTERS.map((filter) => ({ group: 'basic', name: t(`choices.filter.${filter}`), other: filter as string, choice: { filter, grade: undefined } })),
    ...RECIPES.map((recipe) => ({ group: recipe.group as string, name: inLanguage(recipe.name, locale), other: `${recipe.name.id} ${recipe.name.en}`, choice: { filter: 'none' as const, grade: { id: recipe.id, amount: 100 } } })),
  ]
  // From two letters on: one letter would draw nearly every look at once.
  const wanted = query.trim().length > 1 ? query.trim().toLowerCase() : ''
  const shown = all.filter((one) => wanted ? `${one.name} ${one.other}`.toLowerCase().includes(wanted) : one.group === group)
  return (
    <Sided label={t('kanvas.filterGroup')} value={wanted ? null : group} options={GROUPS.map((key) => [key, t(`kanvas.filterGroups.${key}`)] as const)} onChange={(next) => { setQuery(''); setGroup(next) }}>
      <div className="relative">
        <Search size={15} aria-hidden="true" className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-muted" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('kanvas.filterSearch', { count: all.length })} aria-label={t('kanvas.filterSearch', { count: all.length })} className={cx(FIELD, 'h-9 pl-8')} />
      </div>
      {look.grade && <Dial label={t('kanvas.filterAmount')} min={0} max={100} value={amount} show={`${amount}%`} reset={100} tag="grade" onChange={(next, tag) => put({ grade: { id: look.grade!.id, amount: next } }, `${clipId}:${tag}`)} />}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2">
        {shown.map((one) => <LookTile key={one.choice.grade?.id ?? one.choice.filter} clip={clip} media={shownOn} choice={one.choice} name={one.name} on={sameChoice(look, one.choice)} sources={sources} pick={pick} />)}
      </div>
      {!shown.length && <p role="status" className="text-sm text-ink-muted">{t('kanvas.filterNothing')}</p>}
      <button type="button" className={cx(SECONDARY, 'w-full')} onClick={toAll}>{t('kanvas.filterAll')}</button>
      <button type="button" className={cx(SECONDARY, 'w-full')} aria-expanded={adjusting} onClick={() => setAdjusting(!adjusting)}><SlidersHorizontal size={15} aria-hidden="true" />{t('kanvas.adjustColour')}</button>
      {adjusting && <LookDials look={look} change={(next, tag) => put(next, `${clipId}:${tag}`)} />}
    </Sided>
  )
}
