'use client'

import { Play, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { emptyDoc } from '@/lib/video/defaults'
import { VIDEO_SIZES, type Clip, type Transition, type VideoDoc } from '@/lib/video/doc'
import { frameAtOrAfter, joints, keepStarts, nearestJoint, transitionsToAll } from '@/lib/video/engine/arrange'
import { drawFrame } from '@/lib/video/engine/draw'
import { TRANSITION_GROUPS } from '@/lib/video/engine/fx/catalogue'
import { resolveSources, type DrawSources, type Scratch } from '@/lib/video/engine/sources'
import { drawTransition } from '@/lib/video/engine/transitions'
import { mediaAssetIds } from '@/lib/video/nested'
import { inLanguage, TRANSITION_PACKS } from '@/lib/video/presets'
import { cx, SECONDARY, Sided } from './controls'
import { useEditor } from './editor-context'
import { Dial, endGesture, gestureTag } from './inspector-parts'
import { TileButton, useTileSources, useTurn } from './tiles'

type GroupId = keyof typeof TRANSITION_GROUPS | 'packs'
const GROUP_IDS = [...Object.keys(TRANSITION_GROUPS) as (keyof typeof TRANSITION_GROUPS)[], 'packs'] as const satisfies readonly GroupId[]

const WIDE = 120
const LOOP_MS = 1600

/** One clip alone, as it looks in the middle of its time: one side of the example. */
function still(doc: VideoDoc, clip: Clip, width: number, height: number, sources: DrawSources): Scratch {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const ctx = canvas.getContext('2d')!
  drawFrame(ctx, { ...emptyDoc(doc.ratio), background: doc.background, clips: [{ ...clip, transition: { kind: 'none', durationMs: clip.transition.durationMs } }] }, clip.durationMs / 2, sources)
  return { canvas, ctx, width, height, tag: '' }
}

/** Plays on its own while pointed at. The first drawing of many of them builds a shader, so the tiles take turns. */
function JointTile({ which, on, draw, pick, ...rest }: { size: readonly [number, number]; which: Transition; label: string; on: boolean; draw: (ctx: CanvasRenderingContext2D, which: Transition, ms: number) => void; pick: () => void }) {
  const ready = useTurn(`transition:${which}`)
  return <TileButton {...rest} rest={750} loop={ready ? LOOP_MS : 0} aria-pressed={on} draw={(ctx, ms) => draw(ctx, ready ? which : 'fade', ms)} onClick={pick} />
}

/** Panel Transisi (SPEK-UI 8.5): a ready pack for all joints, or one joint at a time. */
export function TransitionsPanel() {
  const { doc, files, edit, playhead, seek, toggle, pause, playing, locale } = useEditor()
  const t = useTranslations('video')
  // The joint nearest to the playhead; a click on a joint in the timeline moves the playhead onto it.
  const clipId = useSyncExternalStore(playhead.subscribe, () => nearestJoint(doc, playhead.get())?.clipId ?? null, () => null)
  const joint = joints(doc).find((one) => one.clipId === clipId) ?? null
  const before = joint ? doc.clips[joint.index - 1] : null
  const after = joint ? doc.clips[joint.index] : null
  const media = [before, after].flatMap((clip) => clip ? mediaAssetIds(clip.media) : [])
  const sources = useTileSources(files, media)
  const { width, height } = VIDEO_SIZES[doc.ratio]
  const size = [WIDE, Math.round(Math.min(150, (WIDE * height) / width))] as const
  const sides = before && after && typeof document !== 'undefined' ? [still(doc, before, WIDE, size[1], sources), still(doc, after, WIDE, size[1], sources)] as const : null
  const stop = useRef<number>(undefined)
  const [group, setGroup] = useState<GroupId>('basic')
  useEffect(() => () => window.clearTimeout(stop.current), [])

  if (!joint || !after || !sides) return <div className="px-4 py-2"><p className="text-sm font-medium text-ink">{t('kanvas.needTwo')}</p><p className="mt-1 text-sm text-ink-muted">{t('kanvas.needTwoHint')}</p></div>
  const { kind, durationMs } = after.transition
  const change = (to: (now: VideoDoc) => VideoDoc, tag: string) => edit((now) => keepStarts(now, to(now), (assetId) => files[assetId]?.durationMs), tag)
  const put = (next: Partial<Clip['transition']>, tag: string) => change((now) => ({ ...now, clips: now.clips.map((clip) => clip.id === after.id ? { ...clip, transition: { ...clip.transition, ...next } } : clip) }), `${after.id}:${tag}`)
  const once = (next: Partial<Clip['transition']>) => { endGesture(); put(next, gestureTag('transition')) }
  const drawExample = (ctx: CanvasRenderingContext2D, which: Transition, ms: number) => {
    const progress = Math.min(1, Math.max(0, (ms - 350) / 800))
    if (which === 'none') ctx.drawImage(sides[ms < 750 ? 0 : 1].canvas, 0, 0)
    else drawTransition(ctx, { ...after.transition, kind: which }, progress, sides[0], sides[1], resolveSources(ctx, sources), ms, size[0], size[1])
  }
  const play = () => {
    window.clearTimeout(stop.current)
    seek(Math.max(0, joint.atMs - joint.playsMs / 2 - 500))
    if (!playing) toggle()
    // Back onto the joint, so the panel keeps showing the one that was played.
    stop.current = window.setTimeout(() => { pause(); seek(frameAtOrAfter(joint.atMs)) }, joint.playsMs + 1000)
  }
  return (
    <div id="video-joint">
      <Sided label={t('kanvas.transitionGroup')} value={group} options={GROUP_IDS.map((id) => [id, t(`kanvas.transitionGroups.${id}`)] as const)} onChange={setGroup}>
        {group === 'packs' ? (
          <>
            <p className="text-xs text-ink-muted">{t('kanvas.packsHint')}</p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2">
              {TRANSITION_PACKS.map((pack) => (
                <button key={pack.id} type="button" title={inLanguage(pack.hint, locale)} className={cx(SECONDARY, 'px-2')} onClick={() => { endGesture(); change((now) => transitionsToAll(now, pack.steps), gestureTag('pack')) }}>{inLanguage(pack.name, locale)}</button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h3 className="text-[13px] font-semibold text-ink">{t('kanvas.joint', { from: joint.index, to: joint.index + 1 })}</h3>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-1.5">
              {(group === 'basic' ? ['none', ...TRANSITION_GROUPS.basic] as const : TRANSITION_GROUPS[group]).map((which) => (
                <JointTile key={which} size={size} which={which} label={t(`choices.transition.${which}`)} on={kind === which} draw={drawExample} pick={() => once({ kind: which })} />
              ))}
            </div>
            {kind !== 'none' && (
              <>
                <Dial label={t('inspector.transitionMs')} min={100} max={1500} step={50} value={durationMs} reset={400} tag="duration" show={t('kanvas.seconds', { value: (durationMs / 1000).toLocaleString(locale) })} onChange={(value, tag) => put({ durationMs: value }, tag)} />
                {joint.shortened && <p role="status" className="text-xs text-amber-800">{t('kanvas.shortened', { seconds: (joint.playsMs / 1000).toLocaleString(locale, { maximumFractionDigits: 1 }) })}</p>}
                <button type="button" className={cx(SECONDARY, 'h-9 w-full')} onClick={play}><Play size={15} aria-hidden="true" />{t('kanvas.playTransition')}</button>
                <button type="button" className={cx(SECONDARY, 'h-9 w-full')} onClick={() => { endGesture(); change((now) => transitionsToAll(now, [after.transition]), gestureTag('all')) }}>{t('inspector.transitionAll')}</button>
                <button type="button" className={cx(SECONDARY, 'h-9 w-full')} onClick={() => once({ kind: 'none' })}><Trash2 size={15} aria-hidden="true" />{t('kanvas.removeTransition')}</button>
              </>
            )}
          </>
        )}
      </Sided>
    </div>
  )
}
