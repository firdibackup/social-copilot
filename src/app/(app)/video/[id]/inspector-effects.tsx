'use client'

import { ArrowDown, ArrowUp, Trash2, Wand2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { plainUrl } from '@/lib/video/client'
import { pixelsOf } from '@/lib/video/cover-browser'
import { ADJUSTS, MASK_SHAPES, type ChromaKey, type Clip, type Effects, type FxUse, type Lamp, type Mask, type Overlay, type VideoDoc } from '@/lib/video/doc'
import { autoColor } from '@/lib/video/engine/smart'
import { cx, FOCUS, percent, SECONDARY, Select, Switch } from './controls'
import { useEditor } from './editor-context'
import { Tool, useWork } from './inspector-smart'
import { Dial, endGesture, gestureTag, Ink, Section } from './inspector-parts'

/** What effects can be on. */
export type Layered = Clip | Overlay

const MASK: Mask = { shape: 'ellipse', x: 0, y: 0, width: 0.6, height: 0.6, rotation: 0, feather: 0.05 }
const KEY: ChromaKey = { color: '#00b140', similarity: 0.4, smooth: 0.1, spill: 0.5, shadow: 0 }
const LAMP: Lamp = { x: 0.5, y: 0.35, strength: 0.6, width: 0.5, color: '#fff1d6', dim: 0.3 }
/** These only go one way: there is no less than none of them. */
const ONE_WAY: readonly string[] = ['hdr', 'sharpen', 'denoise', 'grain', 'fade']

/** Changes the effects of a clip or a layer; a part set to `undefined` is taken off. */
export function withEffects(doc: VideoDoc, id: string, change: (old: Effects) => Partial<Effects>): VideoDoc {
  const next = <T extends Layered>(item: T): T => {
    if (item.id !== id) return item
    const effects = Object.fromEntries(Object.entries({ ...item.effects, ...change(item.effects ?? {}) }).filter(([, value]) => value && Object.keys(value).length)) as Effects
    return { ...item, effects: Object.keys(effects).length ? effects : undefined }
  }
  return { ...doc, clips: doc.clips.map(next), overlays: doc.overlays.map(next) }
}

export function useEffectsOf(id: string) {
  const { edit } = useEditor()
  const change = (to: (old: Effects) => Partial<Effects>, tag: string) => edit((now) => withEffects(now, id, to), `${id}:${tag}`)
  return { change, once: (to: (old: Effects) => Partial<Effects>) => { endGesture(); change(to, gestureTag('effects')) } }
}

const ICON = cx('flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink disabled:opacity-35', FOCUS)

/** The effects that are on, in the order they work, with their sliders. */
export function FxList({ item }: { item: Layered }) {
  const t = useTranslations('video')
  const { change, once } = useEffectsOf(item.id)
  const list = item.effects?.fx ?? []
  const put = (index: number, patch: Partial<FxUse>, tag: string) => change((old) => ({ fx: old.fx?.map((one, at) => at === index ? { ...one, ...patch } : one) }), `fx${index}:${tag}`)
  const move = (index: number, to: number) => once((old) => {
    const fx = [...old.fx ?? []]
    fx.splice(to, 0, ...fx.splice(index, 1))
    return { fx }
  })
  return (
    <ul className="space-y-2">
      {list.map((one, index) => (
        <li key={`${one.kind}:${index}`} className="rounded-lg border border-hairline p-2.5">
          <div className="mb-1.5 flex items-center gap-0.5">
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{t(`choices.fx.${one.kind}`)}</span>
            {list.length > 1 && <button type="button" className={ICON} disabled={!index} aria-label={t('kanvas.fx.up')} title={t('kanvas.fx.up')} onClick={() => move(index, index - 1)}><ArrowUp size={15} aria-hidden="true" /></button>}
            {list.length > 1 && <button type="button" className={ICON} disabled={index === list.length - 1} aria-label={t('kanvas.fx.down')} title={t('kanvas.fx.down')} onClick={() => move(index, index + 1)}><ArrowDown size={15} aria-hidden="true" /></button>}
            <button type="button" className={ICON} aria-label={t('kanvas.fx.remove', { name: t(`choices.fx.${one.kind}`) })} title={t('kanvas.fx.removeShort')} onClick={() => once((old) => ({ fx: old.fx?.filter((_, at) => at !== index) }))}><X size={15} aria-hidden="true" /></button>
          </div>
          <div className="space-y-2">
            <Dial label={t('kanvas.fx.amount')} min={0} max={1} step={0.01} value={one.amount} show={percent(one.amount)} reset={0.5} tag={`amount${index}`} onChange={(amount, tag) => put(index, { amount }, tag)} />
            <Dial label={t('kanvas.fx.speed')} min={0} max={3} step={0.05} value={one.speed} show={`${one.speed.toFixed(2)}×`} reset={1} tag={`speed${index}`} onChange={(speed, tag) => put(index, { speed }, tag)} />
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Light and colour set right by the picture itself. */
function AutoColor({ item }: { item: Layered }) {
  const { files, edit, say, locked } = useEditor()
  const t = useTranslations('video.kanvas.smart')
  const { busy, run } = useWork()
  const { media } = item
  const url = media.kind === 'color' ? undefined : files[media.assetId]?.url
  if (media.kind === 'color') return null
  const fix = () => run('color', async () => {
    const found = autoColor(await pixelsOf(plainUrl(url!), media.kind === 'video' ? media.trimStartMs + (item.durationMs * media.speed) / 2 : undefined))
    edit((now) => withEffects(now, item.id, (old) => ({ adjust: { ...old.adjust, ...found } })))
    say(t('colorDone'))
  })
  return <Tool icon={Wand2} label={t(busy ? 'colorBusy' : 'color')} busy={!!busy} disabled={locked || !url} onClick={() => void fix()} />
}

/** Effects, fine colour, mask, green screen and lamp of a clip or a layer. */
export function EffectFields({ item, picture }: { item: Layered; picture: boolean }) {
  const { openPanel } = useEditor()
  const t = useTranslations('video.kanvas.fx')
  const { change, once } = useEffectsOf(item.id)
  const { fx, adjust = {}, mask, key, lamp } = item.effects ?? {}
  const dials = <K extends 'mask' | 'key' | 'lamp'>(part: K, value: NonNullable<Effects[K]>, names: readonly (readonly [name: string, label: string, min: number, max: number, reset: number, degrees?: true])[]) =>
    names.map(([name, label, min, max, reset, degrees]) => {
      const now = (value as unknown as Record<string, number>)[name]
      return <Dial key={name} label={label} min={min} max={max} step={degrees ? 1 : 0.01} value={now} show={degrees ? `${Math.round(now)}°` : percent(now)} reset={reset} tag={`${part}:${name}`}
        onChange={(next, tag) => change((old) => ({ [part]: { ...old[part], [name]: next } }), tag)} />
    })
  return (
    <>
      <Section title={t('title')} open={!!fx?.length}
        aside={<button type="button" onClick={() => openPanel('effects')} className="rounded px-1 text-xs font-medium text-accent-deep hover:underline focus-visible:outline-2 focus-visible:outline-accent">{t('choose')}</button>}>
        {fx?.length ? <FxList item={item} /> : <p className="text-xs leading-relaxed text-ink-muted">{t('none')}</p>}
      </Section>
      {picture && (
        <Section title={t('adjust')} open={Object.values(adjust).some(Boolean)}>
          <AutoColor item={item} />
          {ADJUSTS.map((name) => (
            <Dial key={name} label={t(`adjusts.${name}`)} min={ONE_WAY.includes(name) ? 0 : -1} max={1} step={0.01} value={adjust[name] ?? 0} show={String(Math.round((adjust[name] ?? 0) * 100))} reset={0} tag={`adjust:${name}`}
              onChange={(next, tag) => change((old) => ({ adjust: { ...old.adjust, [name]: next || undefined } }), tag)} />
          ))}
          {Object.values(adjust).some(Boolean) && <button type="button" className={cx(SECONDARY, 'h-9 w-full')} onClick={() => once(() => ({ adjust: undefined }))}><Trash2 size={15} aria-hidden="true" />{t('adjustReset')}</button>}
        </Section>
      )}
      <Section title={t('mask')} open={!!mask}>
        <Switch label={t('maskOn')} on={!!mask} onChange={(on) => once(() => ({ mask: on ? MASK : undefined }))} />
        {mask && (
          <>
            <Select label={t('maskShape')} value={mask.shape} options={MASK_SHAPES.map((shape) => [shape, t(`maskShapes.${shape}`)] as const)} onChange={(shape) => once((old) => ({ mask: { ...old.mask!, shape } }))} />
            {dials('mask', mask, [
              ['x', t('maskDials.x'), -0.5, 0.5, 0], ['y', t('maskDials.y'), -0.5, 0.5, 0],
              ...(mask.shape === 'linear' ? [] : [...(mask.shape === 'mirror' ? [] : [['width', t('maskDials.width'), 0.02, 1.5, 0.6] as const]), ['height', t('maskDials.height'), 0.02, 1.5, 0.6] as const]),
              ['rotation', t('maskDials.rotation'), -180, 180, 0, true], ['feather', t('maskDials.feather'), 0, 1, 0.05],
            ])}
            <Switch label={t('maskInvert')} on={!!mask.invert} onChange={(on) => once((old) => ({ mask: { ...old.mask!, invert: on || undefined } }))} />
          </>
        )}
      </Section>
      {picture && (
        <Section title={t('key')} open={!!key}>
          <Switch label={t('keyOn')} on={!!key} onChange={(on) => once(() => ({ key: on ? KEY : undefined }))} />
          {key && (
            <>
              <Ink label={t('keyColor')} value={key.color} tag="key" onChange={(color, tag) => change((old) => ({ key: { ...old.key!, color } }), tag)} />
              {dials('key', key, [['similarity', t('keyDials.similarity'), 0, 1, 0.4], ['smooth', t('keyDials.smooth'), 0, 1, 0.1], ['spill', t('keyDials.spill'), 0, 1, 0.5], ['shadow', t('keyDials.shadow'), 0, 1, 0]])}
            </>
          )}
        </Section>
      )}
      <Section title={t('lamp')} open={!!lamp}>
        <Switch label={t('lampOn')} on={!!lamp} onChange={(on) => once(() => ({ lamp: on ? LAMP : undefined }))} />
        {lamp && (
          <>
            <Ink label={t('lampColor')} value={lamp.color} tag="lamp" onChange={(color, tag) => change((old) => ({ lamp: { ...old.lamp!, color } }), tag)} />
            {dials('lamp', lamp, [['x', t('lampDials.x'), 0, 1, 0.5], ['y', t('lampDials.y'), 0, 1, 0.35], ['strength', t('lampDials.strength'), 0, 1, 0.6], ['width', t('lampDials.width'), 0, 1, 0.5], ['dim', t('lampDials.dim'), 0, 1, 0.3]])}
          </>
        )}
      </Section>
    </>
  )
}
