'use client'

import { useTranslations } from 'next-intl'
import { useId } from 'react'
import { FontPicker } from '@/components/font-picker'
import type { Locale } from '@/i18n/locale-config'
import type { AudioItem, Clip, Look, Media, Overlay, TextItem, Transform, VideoDoc, VideoRatio } from '@/lib/video/doc'
import { VIDEO_SIZES } from '@/lib/video/doc'
import { MAX_SPEED, MIN_ITEM_MS, MIN_SPEED, moveItem, setSpeed, trim } from '@/lib/video/engine'
import type { VideoMedia } from '@/lib/video/options'
import { TRANSITION_PACKS } from '@/lib/video/presets'
import { ANIMS, DOC_LIMITS, FILTERS, MOTIONS, TRANSITIONS } from '@/lib/video/validate'
import { Color, cx, FIELD, Group, percent, Seconds, SECONDARY, Segmented, Select, Slider, Switch } from './controls'
import { sourceLength } from './timeline-view'
import type { Edit } from './use-project'

interface Props { doc: VideoDoc; selectedId: string | null; files: Readonly<Record<string, VideoMedia>>; edit: Edit; locale: Locale }
type T = ReturnType<typeof useTranslations<'video'>>

const RATIOS = Object.keys(VIDEO_SIZES) as VideoRatio[]
const swap = <I extends { id: string }>(items: I[], next: I) => items.map((item) => item.id === next.id ? next : item)

export function Inspector({ doc, selectedId, files, edit, locale }: Props) {
  const t = useTranslations('video')
  const clip = doc.clips.find((item) => item.id === selectedId)
  const text = doc.texts.find((item) => item.id === selectedId)
  const overlay = doc.overlays.find((item) => item.id === selectedId)
  const audio = doc.audio.find((item) => item.id === selectedId)
  /** Changes of one control on one item are one undo step. */
  const tag = (name: string) => `${selectedId}:${name}`
  if (clip) return <ClipFields key={clip.id} {...{ clip, doc, files, edit, t, tag }} />
  if (text) return <TextFields key={text.id} {...{ item: text, doc, edit, t, tag }} />
  if (overlay) return <OverlayFields key={overlay.id} {...{ item: overlay, doc, files, edit, t, tag }} />
  if (audio) return <AudioFields key={audio.id} {...{ item: audio, doc, files, edit, t, tag }} />
  return (
    <>
      <p className="border-b border-hairline px-4 py-4 text-sm text-ink-muted">{t('inspector.none')}</p>
      <Group title={t('editor.project')}>
        <Segmented label={t('inspector.shape')} value={doc.ratio} options={RATIOS.map((ratio) => [ratio, ratio] as const)} onChange={(ratio) => edit((now) => ({ ...now, ratio }))} />
        <Color label={t('inspector.background')} value={doc.background} onChange={(background) => edit((now) => ({ ...now, background }), 'background')} />
      </Group>
      {doc.clips.length > 1 && (
        <Group title={t('inspector.packs')}>
          <div className="grid grid-cols-2 gap-2">
            {TRANSITION_PACKS.map((pack) => (
              <button key={pack.id} type="button" className={cx(SECONDARY, 'px-2')} onClick={() => edit((now) => ({
                ...now, clips: now.clips.map((one, i) => i ? { ...one, transition: { ...pack.steps[(i - 1) % pack.steps.length] } } : one),
              }))}>{locale === 'en' ? pack.en : pack.name}</button>
            ))}
          </div>
        </Group>
      )}
    </>
  )
}

type Tag = (name: string) => string

function LookFields({ look, change, t }: { look: Look; change: (look: Look, name: string) => void; t: T }) {
  return (
    <Group title={t('inspector.look')}>
      <Select label={t('inspector.filter')} value={look.filter} options={FILTERS.map((key) => [key, t(`choices.filter.${key}`)] as const)} onChange={(filter) => change({ ...look, filter }, 'filter')} />
      {(['brightness', 'contrast', 'saturation'] as const).map((key) => <Slider key={key} label={t(`inspector.${key}`)} min={-100} max={100} value={look[key]} onChange={(value) => change({ ...look, [key]: value }, key)} />)}
    </Group>
  )
}

/** Speed and sound of a video file; `setSpeed` changes the length with it. */
function VideoFields({ id, media, edit, t, tag, onVolume }: { id: string; media: Extract<Media, { kind: 'video' }>; edit: Edit; t: T; tag: Tag; onVolume: (volume: number) => void }) {
  return (
    <>
      <Slider label={t('inspector.speed')} min={MIN_SPEED} max={MAX_SPEED} step={0.05} value={media.speed} show={`${media.speed.toFixed(2)}×`} onChange={(speed) => edit((now) => setSpeed(now, id, speed), tag('speed'))} />
      <Slider label={t('inspector.volume')} min={0} max={1} step={0.05} value={media.volume} show={percent(media.volume)} onChange={onVolume} />
    </>
  )
}

function ClipFields({ clip, doc, files, edit, t, tag }: { clip: Clip; doc: VideoDoc; files: Props['files']; edit: Edit; t: T; tag: Tag }) {
  const set = (change: Partial<Clip>, name: string) => edit((now) => ({ ...now, clips: now.clips.map((item) => item.id === clip.id ? { ...item, ...change } : item) }), tag(name))
  const { media } = clip
  return (
    <>
      <Group title={t('timeline.clip', { number: doc.clips.indexOf(clip) + 1, seconds: (clip.durationMs / 1000).toFixed(1) })}>
        <Seconds label={t('inspector.duration')} ms={clip.durationMs} min={MIN_ITEM_MS} onChange={(ms) => edit((now) => trim(now, clip.id, 'end', ms - clip.durationMs, sourceLength(now, clip.id, files)))} />
        {media.kind === 'color' ? <Color label={t('inspector.color')} value={media.color} onChange={(color) => set({ media: { kind: 'color', color } }, 'color')} /> : (
          <>
            <Segmented label={t('inspector.fit')} value={clip.fit} options={(['cover', 'contain', 'blur'] as const).map((fit) => [fit, t(`inspector.${fit}`)] as const)} onChange={(fit) => set({ fit }, 'fit')} />
            <Slider label={t('inspector.zoom')} min={1} max={3} step={0.05} value={clip.zoom} show={percent(clip.zoom)} onChange={(zoom) => set({ zoom }, 'zoom')} />
            <Slider label={t('inspector.focusX')} min={0} max={1} step={0.01} value={clip.focus.x} show={percent(clip.focus.x)} onChange={(x) => set({ focus: { ...clip.focus, x } }, 'focusX')} />
            <Slider label={t('inspector.focusY')} min={0} max={1} step={0.01} value={clip.focus.y} show={percent(clip.focus.y)} onChange={(y) => set({ focus: { ...clip.focus, y } }, 'focusY')} />
            <Switch label={t('inspector.flip')} on={clip.flipX} onChange={(flipX) => set({ flipX }, 'flip')} />
            <Select label={t('inspector.motion')} value={clip.motion} options={MOTIONS.map((key) => [key, t(`choices.motion.${key}`)] as const)} onChange={(motion) => set({ motion, motionSpan: undefined }, 'motion')} />
          </>
        )}
        {media.kind === 'video' && <VideoFields id={clip.id} {...{ media, edit, t, tag }} onVolume={(volume) => set({ media: { ...media, volume } }, 'volume')} />}
        {clip.credit && <p className="text-xs break-words text-ink-muted">{t('inspector.credit', { credit: clip.credit })}</p>}
      </Group>
      <Group title={t('inspector.transition')}>
        {doc.clips[0].id === clip.id ? <p className="text-sm text-ink-muted">{t('inspector.transitionFirst')}</p> : (
          <>
            <Select label={t('inspector.transition')} value={clip.transition.kind} options={TRANSITIONS.map((key) => [key, t(`choices.transition.${key}`)] as const)} onChange={(kind) => set({ transition: { ...clip.transition, kind } }, 'transition')} />
            {clip.transition.kind !== 'none' && <Slider label={t('inspector.transitionMs')} min={100} max={2000} step={50} value={clip.transition.durationMs} show={(clip.transition.durationMs / 1000).toFixed(2)} onChange={(durationMs) => set({ transition: { ...clip.transition, durationMs } }, 'transitionMs')} />}
            <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => edit((now) => ({ ...now, clips: now.clips.map((item) => ({ ...item, transition: { ...clip.transition } })) }))}>{t('inspector.transitionAll')}</button>
          </>
        )}
      </Group>
      {media.kind !== 'color' && <LookFields look={clip.look} change={(look, name) => set({ look }, name)} t={t} />}
    </>
  )
}

function Timing({ item, files, doc, edit, t }: { item: { id: string; startMs: number; durationMs: number }; files: Props['files']; doc: VideoDoc; edit: Edit; t: T }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <Seconds label={t('inspector.start')} ms={item.startMs} onChange={(ms) => edit((now) => moveItem(now, item.id, ms))} />
      <Seconds label={t('inspector.duration')} ms={item.durationMs} min={MIN_ITEM_MS} onChange={(ms) => edit((now) => trim(now, item.id, 'end', ms - item.durationMs, sourceLength(doc, item.id, files)))} />
    </div>
  )
}

function Place({ transform, change, t }: { transform: Transform; change: (transform: Transform, name: string) => void; t: T }) {
  const slider = (key: keyof Transform, min: number, max: number, step: number, show: string) =>
    <Slider label={t(`inspector.${key}`)} min={min} max={max} step={step} value={transform[key]} show={show} onChange={(value) => change({ ...transform, [key]: value }, key)} />
  return (
    <>
      {slider('x', 0, 1, 0.01, percent(transform.x))}
      {slider('y', 0, 1, 0.01, percent(transform.y))}
      {slider('scale', 0.2, 3, 0.05, percent(transform.scale))}
      {slider('rotation', -180, 180, 1, `${Math.round(transform.rotation)}°`)}
      {slider('opacity', 0, 1, 0.05, percent(transform.opacity))}
    </>
  )
}

function Anims({ item, change, t }: { item: Pick<TextItem, 'enter' | 'exit'>; change: (change: Partial<Pick<TextItem, 'enter' | 'exit'>>, name: string) => void; t: T }) {
  const options = ANIMS.map((key) => [key, t(`choices.anim.${key}`)] as const)
  return (
    <div className="grid grid-cols-2 gap-3">
      <Select label={t('inspector.enter')} value={item.enter} options={options} onChange={(enter) => change({ enter }, 'enter')} />
      <Select label={t('inspector.exit')} value={item.exit} options={options.filter(([key]) => key !== 'typewriter')} onChange={(exit) => change({ exit }, 'exit')} />
    </div>
  )
}

function TextFields({ item, doc, edit, t, tag }: { item: TextItem; doc: VideoDoc; edit: Edit; t: T; tag: Tag }) {
  const id = useId()
  const set = (change: Partial<TextItem>, name: string) => edit((now) => { const old = now.texts.find((one) => one.id === item.id); return old ? { ...now, texts: swap(now.texts, { ...old, ...change }) } : now }, tag(name))
  const { style } = item
  const look = (change: Partial<typeof style>, name: string) => set({ style: { ...style, ...change } }, name)
  return (
    <>
      <Group title={t('inspector.text')}>
        <label htmlFor={id} className="sr-only">{t('inspector.text')}</label>
        <textarea id={id} rows={3} maxLength={DOC_LIMITS.text} value={item.text} onChange={(event) => set({ text: event.target.value }, 'text')} className={cx(FIELD, 'py-2')} />
        <FontPicker label={t('inspector.font')} labelClassName="mb-1 block text-xs text-ink-muted" value={style.font} onChange={(font) => look({ font }, 'font')} className="h-9 w-full rounded-lg border border-hairline bg-white px-2 text-sm" />
        <Slider label={t('inspector.size')} min={0.02} max={0.3} step={0.005} value={style.size} show={String(Math.round(style.size * 1080))} onChange={(size) => look({ size }, 'size')} />
        <Color label={t('inspector.color')} value={style.color} onChange={(color) => look({ color }, 'color')} />
        <Segmented label={t('inspector.align')} value={style.align} options={(['left', 'center', 'right'] as const).map((align) => [align, t(`inspector.${align}`)] as const)} onChange={(align) => look({ align }, 'align')} />
        <Switch label={t('inspector.bold')} on={style.weight >= 700} onChange={(on) => look({ weight: on ? 800 : 400 }, 'bold')} />
        <Switch label={t('inspector.italic')} on={style.italic} onChange={(italic) => look({ italic }, 'italic')} />
        <Switch label={t('inspector.uppercase')} on={style.uppercase} onChange={(uppercase) => look({ uppercase }, 'uppercase')} />
        <Switch label={t('inspector.shadow')} on={style.shadow} onChange={(shadow) => look({ shadow }, 'shadow')} />
        <Switch label={t('inspector.stroke')} on={style.stroke !== null} onChange={(on) => look({ stroke: on ? { color: '#000000', width: 0.006 } : null }, 'stroke')} />
        {style.stroke && <Color label={t('inspector.color')} value={style.stroke.color} onChange={(color) => look({ stroke: style.stroke && { ...style.stroke, color } }, 'strokeColor')} />}
        <Switch label={t('inspector.box')} on={style.box !== null} onChange={(on) => look({ box: on ? { color: '#171827', opacity: 0.85, radius: 0.02 } : null }, 'box')} />
        {style.box && <Color label={t('inspector.color')} value={style.box.color} onChange={(color) => look({ box: style.box && { ...style.box, color } }, 'boxColor')} />}
      </Group>
      <Group title={t('inspector.start')}>
        <Timing {...{ item, doc, edit, t }} files={{}} />
        <Anims item={item} change={set} t={t} />
      </Group>
      <Group title={t('inspector.width')}>
        <Slider label={t('inspector.width')} min={0.1} max={1} step={0.01} value={item.width} show={percent(item.width)} onChange={(width) => set({ width }, 'width')} />
        <Place transform={item.transform} change={(transform, name) => set({ transform }, name)} t={t} />
      </Group>
    </>
  )
}

function OverlayFields({ item, doc, files, edit, t, tag }: { item: Overlay; doc: VideoDoc; files: Props['files']; edit: Edit; t: T; tag: Tag }) {
  const set = (change: Partial<Overlay>, name: string) => edit((now) => { const old = now.overlays.find((one) => one.id === item.id); return old ? { ...now, overlays: swap(now.overlays, { ...old, ...change }) } : now }, tag(name))
  const { media } = item
  return (
    <>
      <Group title={t('timeline.overlays')}>
        <Timing {...{ item, doc, files, edit, t }} />
        <Anims item={item} change={set} t={t} />
        {media.kind === 'video' && <VideoFields id={item.id} {...{ media, edit, t, tag }} onVolume={(volume) => set({ media: { ...media, volume } }, 'volume')} />}
      </Group>
      <Group title={t('inspector.width')}>
        <Slider label={t('inspector.width')} min={0.05} max={1} step={0.01} value={item.width} show={percent(item.width)} onChange={(width) => set({ width }, 'width')} />
        <Slider label={t('inspector.height')} min={0.05} max={1} step={0.01} value={item.height} show={percent(item.height)} onChange={(height) => set({ height }, 'height')} />
        <Slider label={t('inspector.radius')} min={0} max={0.3} step={0.01} value={item.radius} show={percent(item.radius)} onChange={(radius) => set({ radius }, 'radius')} />
        <Place transform={item.transform} change={(transform, name) => set({ transform }, name)} t={t} />
      </Group>
      <LookFields look={item.look} change={(look, name) => set({ look }, name)} t={t} />
    </>
  )
}

function AudioFields({ item, doc, files, edit, t, tag }: { item: AudioItem; doc: VideoDoc; files: Props['files']; edit: Edit; t: T; tag: Tag }) {
  const set = (change: Partial<AudioItem>, name: string) => edit((now) => { const old = now.audio.find((one) => one.id === item.id); return old ? { ...now, audio: swap(now.audio, { ...old, ...change }) } : now }, tag(name))
  const fade = (key: 'fadeInMs' | 'fadeOutMs', label: string) => <Slider label={label} min={0} max={Math.min(5000, item.durationMs)} step={100} value={item[key]} show={(item[key] / 1000).toFixed(1)} onChange={(value) => set({ [key]: value }, key)} />
  return (
    <Group title={t(`timeline.${item.role}`)}>
      <Timing {...{ item, doc, files, edit, t }} />
      <Slider label={t('inspector.volume')} min={0} max={1} step={0.05} value={item.volume} show={percent(item.volume)} onChange={(volume) => set({ volume }, 'volume')} />
      {fade('fadeInMs', t('inspector.fadeIn'))}
      {fade('fadeOutMs', t('inspector.fadeOut'))}
      {item.role === 'music' && <Switch label={t('inspector.duck')} on={item.duck} onChange={(duck) => set({ duck }, 'duck')} />}
    </Group>
  )
}
