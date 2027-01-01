'use client'

import { FRAME_MS, frameAtOrAfter } from '@/lib/video/engine/arrange'
import { ChevronLeft, ChevronRight, Diamond } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, type ReactNode } from 'react'
import { LOOPS, type Ease, type Loop, type Overlay, type TextItem, type Transform, type VideoDoc } from '@/lib/video/doc'
import { enterMsOf, keyframed } from '@/lib/video/engine/anim'
import { clearPoints, easeAt, MAX_KEYFRAMES, pointPosition, pointTimes, propState, setEase, setTransform, togglePoint, type KeyProp } from '@/lib/video/engine/keyframes'
import { ANIMS } from '@/lib/video/validate'
import { cx, FOCUS, IconButton, percent, SECONDARY, Select } from './controls'
import { useEditor } from './editor-context'
import { Dial, endGesture, gestureTag, Section } from './inspector-parts'
import { pinnedDoc, seenOverlay, seenText } from './use-boxes'
import { usePlayhead } from './use-player'

type Moving = TextItem | Overlay

/** Changes a text or a layer, whichever carries the id. */
export function changeMoving(doc: VideoDoc, id: string, change: <T extends Moving>(item: T) => T): VideoDoc {
  const swap = <T extends Moving>(items: T[]) => items.map((item) => item.id === id ? change(item) : item)
  return { ...doc, texts: swap(doc.texts), overlays: swap(doc.overlays) }
}

const PROPS: readonly KeyProp[] = ['position', 'scale', 'rotation', 'opacity']

/** Where the item is now, and how to write a change: into the point at the playhead once it has points. */
function useMoving(item: Moving) {
  const { doc, edit, playhead, say } = useEditor()
  const t = useTranslations('video.kanvas')
  const seen = 'text' in item ? seenText(doc, item) : seenOverlay(doc, item)
  const at = usePlayhead(playhead)
  const local = Math.max(0, Math.min(item.durationMs, at - item.startMs))
  const inside = at >= item.startMs && at <= item.startMs + item.durationMs
  const write = (patch: Partial<Transform>, tag: string) => edit((now) => {
    // Where it is and how big is the owner's from here on; turning and fading leave that to the layout.
    const placed = patch.x !== undefined || patch.y !== undefined || patch.scale !== undefined
    return changeMoving(placed ? pinnedDoc(now, [item.id]) : now, item.id, (one) => {
      const next = setTransform(one, patch, Math.max(0, Math.min(one.durationMs, playhead.get() - one.startMs)))
      if (!next) say(t('maxPoints'), 'bad')
      return next ?? one
    })
  }, `${item.id}:${tag}`)
  return { local, inside, now: keyframed(seen.transform, seen.keyframes, local), write }
}

/** Where it sits and how big, turned and clear it is. */
export function Place({ item, children }: { item: Moving; children?: ReactNode }) {
  const t = useTranslations('video')
  const { inside, now, write } = useMoving(item)
  const frozen = item.keyframes.length > 0 && !inside
  const dial = (key: keyof Transform, label: string, min: number, max: number, step: number, reset: number, show: string) =>
    <Dial label={label} min={min} max={max} step={step} value={now[key]} reset={reset} show={show} tag={key} onChange={(value, tag) => write({ [key]: value }, tag)} />
  return (
    <Section title={t('kanvas.panel.place')}>
      <fieldset disabled={frozen} className={cx('space-y-3', frozen && 'opacity-50')}>
        {dial('scale', t('kanvas.panel.propScale'), 0.1, 4, 0.01, 1, percent(now.scale))}
        {dial('rotation', t('kanvas.panel.propRotation'), -180, 180, 1, 0, `${Math.round(now.rotation)}°`)}
        {dial('opacity', t('kanvas.panel.propOpacity'), 0, 1, 0.01, 1, percent(now.opacity))}
        {dial('x', t('kanvas.panel.x'), 0, 1, 0.005, 0.5, percent(now.x))}
        {dial('y', t('kanvas.panel.y'), 0, 1, 0.005, 0.5, percent(now.y))}
      </fieldset>
      {frozen && <p className="text-xs text-ink-muted">{t('kanvas.panel.outside')}</p>}
      {children}
    </Section>
  )
}

/** How it comes, moves on and goes; choosing one plays it. */
export function Anims({ item }: { item: Moving }) {
  const t = useTranslations('video')
  const { edit, seek, toggle, pause, playing, locale } = useEditor()
  const stop = useRef<number>(undefined)
  useEffect(() => () => window.clearTimeout(stop.current), [])
  const lengthOf = (side: 'enter' | 'exit') =>
    Math.round(enterMsOf({ durationMs: item.durationMs, enter: item[side], enterMs: item[`${side}Ms`] }, 'text' in item ? item.text.length : 0))
  const example = (side: 'enter' | 'exit' | 'loop') => {
    const ms = side === 'loop' ? 2000 : Math.max(900, lengthOf(side) + 200)
    window.clearTimeout(stop.current)
    seek(frameAtOrAfter(side === 'exit' ? Math.max(item.startMs, item.startMs + item.durationMs - ms) : item.startMs))
    if (!playing) toggle()
    stop.current = window.setTimeout(pause, ms)
  }
  const once = (change: Partial<Pick<Moving, 'enter' | 'exit' | 'loop'>>, tag: string) => {
    endGesture()
    edit((now) => changeMoving(now, item.id, (one) => ({ ...one, ...change })), gestureTag(`${item.id}:${tag}`))
  }
  const options = ANIMS.map((key) => [key, t(`choices.anim.${key}`)] as const)
  return (
    <Section title={t('kanvas.panel.anims')}>
      <div className="grid grid-cols-2 gap-3">
        {(['enter', 'exit'] as const).map((side) => (
          <Select key={side} label={t(`inspector.${side}`)} value={item[side]} options={side === 'exit' ? options.filter(([key]) => key !== 'typewriter') : options}
            onChange={(anim) => { once({ [side]: anim }, side); if (anim !== 'none') example(side) }} />
        ))}
      </div>
      {(['enter', 'exit'] as const).filter((side) => item[side] !== 'none').map((side) => (
        <Dial key={side} label={t(`kanvas.panel.${side}Length`)} min={100} max={3000} step={50} value={lengthOf(side)} show={t('kanvas.seconds', { value: (lengthOf(side) / 1000).toLocaleString(locale, { maximumFractionDigits: 2 }) })} tag={`${side}Ms`}
          onChange={(ms, tag) => edit((now) => changeMoving(now, item.id, (one) => ({ ...one, [`${side}Ms`]: ms })), `${item.id}:${tag}`)} />
      ))}
      <Select<Loop | 'none'> label={t('kanvas.panel.loop')} value={item.loop ?? 'none'} options={[['none', t('kanvas.panel.loopNone')] as const, ...LOOPS.map((key) => [key, t(`choices.loop.${key}`)] as const)]}
        onChange={(loop) => { once({ loop: loop === 'none' ? undefined : loop }, 'loop'); if (loop !== 'none') example('loop') }} />
    </Section>
  )
}

/** Keyframes: a diamond for each property, the points one by one, and the movement after a point. */
export function FreeMotion({ item }: { item: Moving }) {
  const t = useTranslations('video.kanvas')
  const { edit, seek, say } = useEditor()
  const { local, inside, now } = useMoving(item)
  const times = pointTimes(item.keyframes)
  const position = pointPosition(item.keyframes, local)
  const eased = easeAt(item.keyframes, local)
  const once = (change: <T extends Moving>(one: T) => T) => { endGesture(); edit((doc) => changeMoving(pinnedDoc(doc, [item.id]), item.id, change), gestureTag(`${item.id}:points`)) }
  const value = (prop: KeyProp) => prop === 'position' ? `${Math.round(now.x * 100)}, ${Math.round(now.y * 100)}` : prop === 'rotation' ? `${Math.round(now.rotation)}°` : percent(now[prop])
  const name = (prop: KeyProp) => t(`panel.prop${prop[0].toUpperCase()}${prop.slice(1)}` as 'panel.propPosition')
  return (
    <Section title={t('panel.keyframes')} open={item.keyframes.length > 0}>
      <p className="text-xs leading-relaxed text-ink-muted">{t('panel.keyframesHint')}</p>
      <ul className="-mx-1">
        {PROPS.map((prop) => {
          const state = propState(item.keyframes, prop, local)
          const full = times.length >= MAX_KEYFRAMES && position.index < 0
          const label = t(state === 'here' ? 'panel.removePoint' : 'panel.addPoint', { name: name(prop) })
          return (
            <li key={prop} className="flex h-9 items-center gap-2 px-1 text-[13px] text-ink">
              <span className="flex-1">{name(prop)}</span>
              <span className="text-xs text-ink-muted tabular-nums">{value(prop)}</span>
              <button type="button" disabled={!inside || full} aria-pressed={state === 'here'} aria-label={label} title={full ? t('maxPoints') : label}
                onClick={() => once((one) => { const next = togglePoint(one, prop, local); if (!next) say(t('maxPoints'), 'bad'); return next ?? one })}
                className={cx('flex size-8 items-center justify-center rounded-lg hover:bg-zinc-100 disabled:opacity-35', state === 'none' ? 'text-ink-muted' : 'text-accent', FOCUS)}>
                <Diamond size={15} fill={state === 'here' ? 'currentColor' : 'none'} aria-hidden="true" />
              </button>
            </li>
          )
        })}
      </ul>
      {!inside && <p className="text-xs text-ink-muted">{t('panel.outside')}</p>}
      {times.length >= MAX_KEYFRAMES && <p className="text-xs text-amber-800">{t('maxPoints')}</p>}
      {times.length > 0 && (
        <>
          <div className="flex items-center justify-between gap-2">
            <IconButton icon={ChevronLeft} label={t('panel.prevPoint')} disabled={position.previous === null} onClick={() => position.previous !== null && seek(frameAtOrAfter(item.startMs + position.previous))} />
            <span className="text-xs text-ink-muted tabular-nums">{position.index >= 0 ? t('panel.pointOf', { number: position.index + 1, count: position.count }) : t('panel.pointCount', { count: position.count })}</span>
            <IconButton icon={ChevronRight} label={t('panel.nextPoint')} disabled={position.next === null} onClick={() => position.next !== null && seek(frameAtOrAfter(item.startMs + Math.min(position.next, item.durationMs - FRAME_MS)))} />
          </div>
          {eased && eased.atMs < times[times.length - 1] && (
            <Select label={t('panel.ease')} value={eased.ease} options={(['inOut', 'linear', 'in', 'out', 'hold'] as const).map((ease) => [ease, t(`panel.eases.${ease}`)] as const)}
              onChange={(ease: Ease) => once((one) => setEase(one, local, ease))} />
          )}
          <button type="button" className={cx(SECONDARY, 'h-9 w-full')} onClick={() => once((one) => clearPoints(one, local))}>{t('panel.clearPoints')}</button>
        </>
      )}
    </Section>
  )
}
