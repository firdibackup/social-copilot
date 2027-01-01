'use client'

import { Component, FlipHorizontal2, FlipVertical2, Group, Type, Ungroup } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useId, useState, type ReactNode } from 'react'
import { isCreditOf, newCredit } from '@/lib/video/defaults'
import {
  BLENDS, VIDEO_MAX_MS, VIDEO_SIZES, isStyled, WORD_FX,
  assetIdOf, type AudioItem, type Clip, type Overlay, type TextItem, type TextStyle, type VideoRatio, type Anim, type StyledPreset, type WordFx,
} from '@/lib/video/doc'
import { CAPTIONS_ID } from '@/lib/video/engine/boxes'
import { MAX_SPEED, MIN_ITEM_MS, MIN_SPEED, moveItem, setSpeed, trim } from '@/lib/video/engine/edit'
import { canGroup, hasGroup } from '@/lib/video/engine/groups'
import { LAYOUTS, splitCount, splitScreen, type LayoutName } from '@/lib/video/engine/split-screen'
import { boxShown } from '@/lib/video/engine/soft'
import { VOICES } from '@/lib/video/options'
import { clipSpans, docDurationMs, pictureSpan } from '@/lib/video/timeline'
import { DOC_LIMITS, MOTIONS, VOICE_EFFECTS, ANIMS } from '@/lib/video/validate'
import { clock, cx, FIELD, FOCUS, percent, Seconds, SECONDARY, Segmented, Select, Switch } from './controls'
import { useEditor } from './editor-context'
import { ComponentFields } from './inspector-component'
import { EffectFields } from './inspector-effects'
import { Anims, changeMoving, FreeMotion, Place } from './inspector-motion'
import { CutoutFields } from './inspector-cutout'
import { BeatTools, CropFields, FilmTools, PauseTool } from './inspector-smart'
import { Decor, Dial, endGesture, gestureTag, Ink, Letters, LookDials, Section } from './inspector-parts'
import { ShapeFields } from './inspector-shape'
import { LayerOrder } from './layer-order'
import { CoverPanel } from './panel-cover'
import { ReplacePicture } from './replace-picture'
import { useModKey } from './shortcuts'
import { sourceLength } from './source-length'
import { useMediaName } from './media-name'
import { useCommands } from './timeline-commands'
import { Whole } from './use-focus'
import { overSubtitles, pinnedDoc } from './use-boxes'

const RATIOS = Object.keys(VIDEO_SIZES) as VideoRatio[]
const SHAPE: Record<VideoRatio, string> = { '9:16': 'h-7 w-4', '4:5': 'h-6 w-5', '1:1': 'size-5.5', '16:9': 'h-4 w-7' }

/** The right panel. With nothing selected it also holds the cover, which stays alive behind the rest: a file may be on its way. */
export function Inspector({ cover }: { cover?: boolean }) {
  const { selection, coverOpen, setCoverOpen } = useEditor()
  const t = useTranslations('video')
  return (
    <>
      {cover && !selection.length && (
        <div role="group" aria-label={t('editor.project')} className="flex gap-5 border-b border-hairline px-4">
          {([[false, 'kanvas.panel.detail'], [true, 'panels.cover']] as const).map(([open, name]) => (
            <button key={name} type="button" aria-pressed={coverOpen === open} onClick={() => setCoverOpen(open)}
              className={cx('-mb-px h-11 border-b-2 text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent', coverOpen === open ? 'border-accent text-ink' : 'border-transparent text-ink-muted hover:text-ink')}>{t(name)}</button>
          ))}
        </div>
      )}
      {!(cover && coverOpen) && <Settings />}
      {cover && <div hidden={!coverOpen} className="pt-3"><Whole><CoverPanel /></Whole></div>}
    </>
  )
}

/** The settings of what is selected, or of the whole video. */
function Settings() {
  const { doc, files, selection, selectedId, locale, path } = useEditor()
  const t = useTranslations('video')
  const nameOf = useMediaName()
  const seconds = (ms: number) => t('kanvas.seconds', { value: (ms / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
  if (selection.length > 1) return <Panel title={t('kanvas.selected', { count: selection.length })} note={t('kanvas.panel.manyHint')}><Together /></Panel>

  const clip = doc.clips.find((item) => item.id === selectedId)
  if (clip) {
    const file = files[assetIdOf(clip.media) ?? '']
    const number = doc.clips.indexOf(clip) + 1
    const kind = clip.media.kind === 'video' ? 'clipVideo' : clip.media.kind === 'image' ? 'clipPhoto' : clip.media.kind === 'group' ? 'clipGroup' : 'clipColor'
    return <Panel key={clip.id} title={clip.media.kind === 'group' ? clip.media.name || t('komponen.title') : (file?.origin === 'upload' && file.title) || t('kanvas.clipName', { number })} note={t(`kanvas.panel.${kind}`, { number, seconds: seconds(clip.durationMs) })}><ClipFields clip={clip} /></Panel>
  }
  const text = doc.texts.find((item) => item.id === selectedId)
  if (text) return <Panel key={text.id} title={t('inspector.text')} note={t('kanvas.panel.shownFor', { seconds: seconds(text.durationMs) })}><TextFields item={text} /></Panel>
  const overlay = doc.overlays.find((item) => item.id === selectedId)
  if (overlay) return <Panel key={overlay.id} title={overlay.media.kind === 'group' || overlay.media.kind === 'adjust' || overlay.shape ? nameOf(overlay) || t('komponen.title') : t('kanvas.panel.overlay')} note={t('kanvas.panel.shownFor', { seconds: seconds(overlay.durationMs) })}><OverlayFields item={overlay} /></Panel>
  const audio = doc.audio.find((item) => item.id === selectedId)
  if (audio) return <Panel key={audio.id} title={t(`timeline.${audio.role}`)} note={seconds(audio.durationMs)}><AudioFields item={audio} /></Panel>
  if (selectedId === CAPTIONS_ID) return <Panel key="captions" title={t('timeline.captions')} note={t('kanvas.panel.captionsHint')}><CaptionFields /></Panel>
  if (path.length) return <Panel key="inside" title={path.at(-1)!.name || t('komponen.title')} note={t('komponen.insideNote')}><InsideFields /></Panel>
  return <Panel key="project" title={t('kanvas.panel.project')} note={t('kanvas.panel.projectHint')}><ProjectFields /></Panel>
}

function Panel({ title, note, children }: { title: string; note: string; children?: ReactNode }) {
  return (
    <>
      <div className="border-b border-hairline px-4 pt-3.5 pb-3">
        <h2 className="truncate text-base font-semibold text-ink">{title}</h2>
        <p className="text-xs text-ink-muted tabular-nums">{note}</p>
      </div>
      {children}
    </>
  )
}

/** Holding the selected items together as one, or letting them go. */
function Together() {
  const { doc, selection, locked } = useEditor()
  const { group, ungroup, combine } = useCommands()
  const t = useTranslations('video.kanvas')
  const words = useTranslations('video.komponen')
  const mod = useModKey()
  return (
    <>
    <LayerOrder />
    <div className="space-y-2 px-4 py-3">
      <button type="button" disabled={locked} onClick={combine} className={cx(SECONDARY, 'h-9 w-full justify-between')}><span className="flex items-center gap-2"><Component size={16} aria-hidden="true" />{words('combine')}</span><kbd className="font-sans text-xs text-ink-muted">Alt G</kbd></button>
      <p className="pb-1 text-xs leading-relaxed text-ink-muted">{words('combineHint')}</p>
      <button type="button" disabled={locked || !canGroup(doc, selection)} onClick={group} className={cx(SECONDARY, 'h-9 w-full justify-between')}><span className="flex items-center gap-2"><Group size={16} aria-hidden="true" />{t('group')}</span><kbd className="font-sans text-xs text-ink-muted">{mod} G</kbd></button>
      <button type="button" disabled={locked || !hasGroup(doc, selection)} onClick={ungroup} className={cx(SECONDARY, 'h-9 w-full justify-between')}><span className="flex items-center gap-2"><Ungroup size={16} aria-hidden="true" />{t('ungroup')}</span><kbd className="font-sans text-xs text-ink-muted">{mod} Shift G</kbd></button>
      <p className="text-xs leading-relaxed text-ink-muted">{t('groupHint')}</p>
      <SplitScreen />
    </div>
    </>
  )
}

/** Playing the chosen photos and films side by side. */
function SplitScreen() {
  const { doc, latest, selection, edit, select, say, locked } = useEditor()
  const t = useTranslations('video.kanvas.layouts')
  const count = splitCount(doc, selection)
  if (count < 2) return null
  const place = (name: LayoutName) => {
    if (!splitScreen(latest(), selection, name)) return say(t('full'), 'bad')
    select(null)
    edit((now) => splitScreen(now, selection, name) ?? now)
    say(t('done'))
  }
  return (
    <div className="space-y-2 border-t border-hairline pt-3">
      <h3 className="text-[13px] font-medium text-ink">{t('title')}</h3>
      <div className="grid grid-cols-5 gap-2">
        {(Object.keys(LAYOUTS) as LayoutName[]).map((name) => (
          <button key={name} type="button" title={t(`names.${name}`)} aria-label={t(`names.${name}`)} disabled={locked || count > LAYOUTS[name].length} onClick={() => place(name)}
            className={cx('rounded-md border border-hairline p-1 hover:border-ink disabled:opacity-35', FOCUS)}>
            <svg viewBox="0 0 9 16" className="w-full" aria-hidden="true">
              {LAYOUTS[name].map(([x, y, width, height], i) => <rect key={i} x={x * 9 + 0.2} y={y * 16 + 0.2} width={width * 9 - 0.4} height={height * 16 - 0.4} rx={0.4} className={name === 'corner' && i > 0 ? 'fill-ink' : 'fill-zinc-300'} />)}
            </svg>
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-ink-muted">{t('hint')}</p>
    </div>
  )
}

/** Nothing chosen while a component is open. */
function InsideFields() {
  const { doc, closeComponent } = useEditor()
  const t = useTranslations('video')
  return (
    <>
      <Section title={t('kanvas.panel.length')}><p className="text-sm text-ink tabular-nums">{clock(docDurationMs(doc), true)}</p></Section>
      <div className="space-y-3 px-4 py-4">
        <p className="text-[13px] leading-relaxed text-ink-muted">{t('komponen.insideHint')}</p>
        <button type="button" onClick={() => closeComponent()} className={cx(SECONDARY, 'h-9 w-full')}>{t('komponen.done')}</button>
      </div>
    </>
  )
}

function ProjectFields() {
  const { doc, edit } = useEditor()
  const t = useTranslations('video')
  const length = docDurationMs(doc)
  return (
    <>
      <Section title={t('kanvas.panel.shape')}>
        <div role="group" aria-label={t('inspector.shape')} className="grid grid-cols-4 gap-1.5">
          {RATIOS.map((ratio) => (
            <button key={ratio} type="button" aria-pressed={doc.ratio === ratio} onClick={() => edit((now) => ({ ...now, ratio }))}
              className={cx('flex h-16 flex-col items-center justify-center gap-1.5 rounded-lg border text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent', doc.ratio === ratio ? 'border-accent bg-accent-soft text-accent-deep' : 'border-hairline text-ink-muted hover:border-zinc-300')}>
              <span aria-hidden="true" className={cx('block rounded-[3px] border-2 border-current', SHAPE[ratio])} />{ratio}
            </button>
          ))}
        </div>
      </Section>
      <Section title={t('inspector.background')}>
        <Ink label={t('inspector.background')} value={doc.background} tag="background" onChange={(background, tag) => edit((now) => ({ ...now, background }), tag)} />
      </Section>
      <Section title={t('kanvas.panel.length')}>
        <p className="text-sm text-ink tabular-nums">{t('kanvas.panel.lengthOf', { now: clock(length, true), max: clock(VIDEO_MAX_MS) })}</p>
        <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-zinc-200"><div className={cx('h-full rounded-full', length > VIDEO_MAX_MS * 0.95 ? 'bg-amber-500' : 'bg-accent')} style={{ width: `${Math.min(100, (length / VIDEO_MAX_MS) * 100)}%` }} /></div>
      </Section>
      {doc.clips.length > 0 && <Section title={t('kanvas.smart.title')}><PauseTool /></Section>}
      <p className="px-4 py-4 text-[13px] leading-relaxed text-ink-muted">{t('kanvas.panel.projectTip')}</p>
    </>
  )
}

function ClipFields({ clip }: { clip: Clip }) {
  const { doc, files, edit, openPanel, say, locale } = useEditor()
  const t = useTranslations('video')
  const creditId = useId()
  // `turn` puts the field back when the answer is the length it already had.
  const [typed, setTyped] = useState<{ turn: number; heldAt: number | null }>({ turn: 0, heldAt: null })
  const lengthen = (now: typeof doc, ms: number) => trim(now, clip.id, 'end', ms - clip.durationMs, sourceLength(now, clip.id, files))
  const setDuration = (ms: number) => {
    const got = lengthen(doc, ms).clips.find((one) => one.id === clip.id)!.durationMs
    setTyped(({ turn }) => ({ turn: turn + 1, heldAt: got > ms ? got : null }))
    edit((now) => lengthen(now, ms))
  }
  const set = (change: Partial<Clip>, tag: string) => edit((now) => ({ ...now, clips: now.clips.map((item) => item.id === clip.id ? { ...item, ...change } : item) }), `${clip.id}:${tag}`)
  const once = (change: Partial<Clip>) => { endGesture(); set(change, gestureTag('set')) }
  const { media, look } = clip
  // A step faster would make two narration lines talk at once, so the dial stops here.
  const faster = media.kind === 'video' && media.speed < MAX_SPEED ? setSpeed(doc, clip.id, media.speed + 0.05).clips.find((one) => one.id === clip.id)!.media : null
  const heldByNarration = faster?.kind === 'video' && media.kind === 'video' && faster.speed < media.speed + 0.04
  const span = clipSpans(doc).find((one) => one.clip.id === clip.id)!
  // The same maker's credit under another clip is not this one's.
  const shownCredit = doc.texts.some((item) => isCreditOf(item.text, clip.credit) && item.startMs < span.endMs - 500 && item.startMs + item.durationMs > span.startMs + 500)
  const showCredit = () => {
    const spans = clipSpans(doc)
    const picture = pictureSpan(spans, spans.findIndex((one) => one.clip.id === clip.id))
    const item = newCredit(clip.credit.slice(0, DOC_LIMITS.text), picture.startMs, picture.endMs - picture.startMs)
    edit((now) => ({ ...now, texts: [...now.texts, item] }))
    say(t('kanvas.panel.creditShown'))
  }
  return (
    <>
      {media.kind === 'group' ? <ComponentFields item={clip} media={media} /> : <ReplacePicture clip={clip} />}
      <Section title={t('kanvas.panel.frame')}>
        {media.kind === 'color' ? <Ink label={t('inspector.color')} value={media.color} tag="color" onChange={(color, tag) => set({ media: { ...media, color } }, tag)} /> : (
          <>
            {media.kind !== 'group' && <Segmented label={t('inspector.fit')} value={clip.fit} options={(['cover', 'contain', 'blur'] as const).map((fit) => [fit, t(`kanvas.panel.fit.${fit}`)] as const)} onChange={(fit) => once({ fit })} />}
            {clip.fit === 'cover' && media.kind !== 'group' && <p className="text-xs leading-relaxed text-ink-muted">{t('kanvas.panel.focusHint')}</p>}
            <Dial label={t('kanvas.panel.zoom')} min={1} max={4} step={0.01} value={Math.max(1, Math.min(4, clip.zoom))} show={percent(clip.zoom)} reset={1} tag="zoom" onChange={(zoom, tag) => set({ zoom }, tag)} />
            <button type="button" aria-pressed={clip.flipX} className={cx(SECONDARY, 'h-9 w-full', clip.flipX && 'border-accent text-accent-deep')} onClick={() => once({ flipX: !clip.flipX })}><FlipVertical2 size={16} aria-hidden="true" />{t('inspector.flip')}</button>
            <button type="button" aria-pressed={clip.flipY} className={cx(SECONDARY, 'h-9 w-full', clip.flipY && 'border-accent text-accent-deep')} onClick={() => once({ flipY: clip.flipY ? undefined : true })}><FlipHorizontal2 size={16} aria-hidden="true" />{t('kanvas.upsideDown')}</button>
          </>
        )}
      </Section>
      {media.kind !== 'color' && (media.kind !== 'group' || clip.zoom > 1) && (
        <Section title={t('kanvas.panel.photoPosition')} open={false}>
          {(['x', 'y'] as const).map((axis) => <Dial key={axis} label={t(`inspector.${axis === 'x' ? 'focusX' : 'focusY'}`)} min={0} max={1} step={0.005} value={clip.focus[axis]} show={percent(clip.focus[axis])} reset={0.5} tag={axis} onChange={(value, tag) => set({ focus: { ...clip.focus, [axis]: value } }, tag)} />)}
        </Section>
      )}
      {media.kind === 'video' && (
        <Section title={t('timeline.video')}>
          <Dial label={t('inspector.speed')} min={MIN_SPEED} max={MAX_SPEED} step={0.05} value={media.speed} show={`${media.speed.toFixed(2)}×`} reset={1} tag="speed" onChange={(speed, tag) => edit((now) => setSpeed(now, clip.id, speed), `${clip.id}:${tag}`)} />
          {heldByNarration && <p className="text-xs leading-relaxed text-amber-800">{t('kanvas.panel.speedHeld')}</p>}
          <Dial label={t('kanvas.panel.originalSound')} min={0} max={2} step={0.05} value={media.volume} show={media.volume ? percent(media.volume) : t('kanvas.panel.muted')} reset={1} tag="volume" onChange={(volume, tag) => set({ media: { ...media, volume } }, tag)} />
        </Section>
      )}
      <FilmTools clip={clip} />
      <CutoutFields item={clip} />
      {media.kind !== 'color' && <CropFields item={clip} change={(crop, tag) => set({ crop }, tag)} />}
      {media.kind !== 'color' && (
        <>
          <Section title={t('kanvas.panel.motion')}>
            <Select label={t('inspector.motion')} value={clip.motion} options={MOTIONS.map((key) => [key, t(`choices.motion.${key}`)] as const)} onChange={(motion) => once({ motion, motionSpan: undefined })} />
          </Section>
          <Section title={t('kanvas.panel.look')} open={!!(look.brightness || look.contrast || look.saturation)}
            aside={<button type="button" onClick={() => openPanel('filters')} className="rounded px-1 text-xs font-medium text-accent-deep hover:underline focus-visible:outline-2 focus-visible:outline-accent">{t('kanvas.panel.filterLink', { name: t(`choices.filter.${look.filter}`) })}</button>}>
            <LookDials look={look} change={(next, tag) => set({ look: next }, tag)} />
          </Section>
        </>
      )}
      <EffectFields item={clip} picture={media.kind !== 'color'} />
      <Section title={t('kanvas.panel.time')} open={false}>
        <Seconds key={typed.turn} label={t('inspector.duration')} ms={clip.durationMs} min={MIN_ITEM_MS} onChange={setDuration} />
        {typed.heldAt === clip.durationMs && (
          <p role="status" className="text-xs leading-relaxed text-amber-800">{t('kanvas.panel.durationHeld', { seconds: t('kanvas.seconds', { value: (clip.durationMs / 1000).toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }) })}</p>
        )}
      </Section>
      {media.kind !== 'group' && <Section title={t('kanvas.panel.source')} open={!!clip.credit}>
        <label htmlFor={creditId} className="block text-xs text-ink-muted">{t('kanvas.panel.credit')}</label>
        {/* A frame with film behind it credits both makers, a line each: an input would join them. */}
        {clip.frame?.film
          ? <textarea id={creditId} rows={2} value={clip.credit} maxLength={601} placeholder={t('kanvas.panel.creditPlaceholder')} onChange={(event) => set({ credit: event.target.value }, gestureTag('credit'))} onBlur={endGesture} className={cx(FIELD, 'py-2')} />
          : <input id={creditId} value={clip.credit} maxLength={200} placeholder={t('kanvas.panel.creditPlaceholder')} onChange={(event) => set({ credit: event.target.value }, gestureTag('credit'))} onBlur={endGesture} className={cx(FIELD, 'h-9')} />}
        <button type="button" disabled={!clip.credit || shownCredit} className={cx(SECONDARY, 'h-9 w-full')} onClick={showCredit}><Type size={15} aria-hidden="true" />{t(shownCredit ? 'kanvas.panel.creditShown' : 'kanvas.panel.showCredit')}</button>
      </Section>}
    </>
  )
}

function Timing({ item }: { item: { id: string; startMs: number; durationMs: number } }) {
  const { files, edit } = useEditor()
  const t = useTranslations('video')
  return (
    <Section title={t('kanvas.panel.time')} open={false}>
      <div className="grid grid-cols-2 gap-3">
        <Seconds label={t('inspector.start')} ms={item.startMs} onChange={(ms) => edit((now) => moveItem(now, item.id, ms))} />
        <Seconds label={t('inspector.duration')} ms={item.durationMs} min={MIN_ITEM_MS} onChange={(ms) => edit((now) => trim(now, item.id, 'end', ms - item.durationMs, sourceLength(now, item.id, files)))} />
      </div>
    </Section>
  )
}

function TextFields({ item }: { item: TextItem }) {
  const { doc, edit } = useEditor()
  const t = useTranslations('video')
  const id = useId()
  const set = (change: (old: TextItem) => Partial<TextItem>, tag: string) => edit((now) => ({ ...now, texts: now.texts.map((one) => one.id === item.id ? { ...one, ...change(one) } : one) }), `${item.id}:${tag}`)
  const style = (patch: Partial<TextStyle>, tag: string) => set((old) => ({ style: { ...old.style, ...patch } }), tag)
  return (
    <>
      {!item.icon && <div className="border-b border-hairline px-4 py-3">
        <label htmlFor={id} className="mb-1 block text-xs text-ink-muted">{t('kanvas.panel.content')}</label>
        <textarea id={id} rows={3} maxLength={DOC_LIMITS.text} value={item.text} onChange={(event) => set(() => ({ text: event.target.value }), gestureTag('text'))} onBlur={endGesture} className={cx(FIELD, 'py-2')} />
      </div>}
      {overSubtitles(doc, item) && <p role="status" className="mx-4 mt-3 rounded-lg bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900">{t('kanvas.panel.onSubtitles')}</p>}
      <LayerOrder id={item.id} />
      {item.icon
        ? (
          <Section title={item.text}>
            <Dial label={t('kanvas.panel.iconSize')} min={0.02} max={0.6} step={0.005} value={item.style.size} show={percent(item.style.size)} tag="size" onChange={(size, tag) => style({ size }, tag)} />
            <Ink label={t('kanvas.panel.iconColor')} value={item.style.color} tag="color" onChange={(color, tag) => style({ color }, tag)} />
          </Section>
        )
        : (
          <Letters style={item.style} change={style}>
            <WordEffect value={item.style.word?.fx ?? 'none'} none="none" onChange={(fx) => { endGesture(); style({ word: fx === 'none' ? undefined : { fx, color: item.style.word?.color ?? '#ffe23c' } }, gestureTag('word')) }} />
            {item.style.word && <Ink label={t('kanvas.panel.wordFxColor')} value={item.style.word.color} tag="wordColor" onChange={(color, tag) => style({ word: { ...item.style.word!, color } }, tag)} />}
          </Letters>
        )}
      <Decor style={item.style} change={style} open={boxShown(item.style.box) || !!item.style.stroke} more />
      <Place item={item}>
        {!item.icon && <Dial label={t('kanvas.panel.boxWidth')} min={0.1} max={1} step={0.01} value={item.width} show={percent(item.width)} tag="width" onChange={(width, tag) => edit((now) => changeMoving(pinnedDoc(now, [item.id]), item.id, (one) => ({ ...one, width })), `${item.id}:${tag}`)} />}
      </Place>
      <Anims item={item} />
      <FreeMotion item={item} />
      <Timing item={item} />
    </>
  )
}

/** What the word being said does; `none` is what stands for nothing. */
function WordEffect<T extends 'none' | 'plain'>({ value, none, onChange }: { value: T | WordFx; none: T; onChange: (value: T | WordFx) => void }) {
  const t = useTranslations('video')
  return <Select<T | WordFx> label={t('kanvas.panel.wordFx')} value={value} options={[[none, t('kanvas.panel.wordFxNone')] as const, ...WORD_FX.map((fx) => [fx, t(`choices.wordFx.${fx}`)] as const)]} onChange={onChange} />
}

function OverlayFields({ item }: { item: Overlay }) {
  const { edit } = useEditor()
  const t = useTranslations('video')
  const set = (change: Partial<Overlay>, tag: string) => edit((now) => changeMoving(now, item.id, (one) => ({ ...one, ...change })), `${item.id}:${tag}`)
  const { media } = item
  // Nothing of its own to see: it changes what lies under it.
  const seen = media.kind !== 'adjust'
  // A bar or a line may be thin.
  const least = media.kind === 'color' ? 0.01 : 0.05
  return (
    <>
      {media.kind === 'group' && <ComponentFields item={item} media={media} />}
      {!seen && <p className="border-b border-hairline px-4 py-3 text-xs leading-relaxed text-ink-muted">{t('komponen.adjustHint')}</p>}
      <LayerOrder id={item.id} />
      {media.kind === 'color' && <ShapeFields item={item} media={media} change={set} />}
      <CutoutFields item={item} />
      {seen && media.kind !== 'color' && <Section title={t('kanvas.panel.shape')}>
        <Dial label={t('inspector.radius')} min={0} max={0.3} step={0.005} value={item.radius} show={percent(item.radius)} reset={0} tag="radius" onChange={(radius, tag) => set({ radius }, tag)} />
        {media.kind === 'video' && <Dial label={t('kanvas.panel.originalSound')} min={0} max={2} step={0.05} value={media.volume} show={media.volume ? percent(media.volume) : t('kanvas.panel.muted')} reset={1} tag="volume" onChange={(volume, tag) => set({ media: { ...media, volume } }, tag)} />}
        {media.kind === 'video' && <Dial label={t('inspector.speed')} min={MIN_SPEED} max={MAX_SPEED} step={0.05} value={media.speed} show={`${media.speed.toFixed(2)}×`} reset={1} tag="speed" onChange={(speed, tag) => edit((now) => setSpeed(now, item.id, speed), `${item.id}:${tag}`)} />}
      </Section>}
      <Place item={item}>
        <Dial label={t('inspector.width')} min={least} max={1} step={0.01} value={item.width} show={percent(item.width)} tag="width" onChange={(width, tag) => set({ width }, tag)} />
        <Dial label={t('inspector.height')} min={least} max={1} step={0.01} value={item.height} show={percent(item.height)} tag="height" onChange={(height, tag) => set({ height }, tag)} />
      </Place>
      {media.kind !== 'color' && seen && <CropFields item={item} change={(crop, tag) => set({ crop }, tag)} />}
      <Anims item={item} />
      <FreeMotion item={item} />
      {media.kind !== 'color' && (
        <Section title={t('kanvas.panel.look')} open={!seen}>
          <LookDials look={item.look} change={(look, tag) => set({ look }, tag)} />
        </Section>
      )}
      <Section title={t('kanvas.fx.blend')} open={!!item.blend}>
        <Select label={t('kanvas.fx.blendMode')} value={item.blend ?? 'none'} options={(['none', ...BLENDS] as const).map((key) => [key, t(`kanvas.fx.blends.${key}`)] as const)}
          onChange={(blend) => { endGesture(); set({ blend: blend === 'none' ? undefined : blend }, gestureTag('blend')) }} />
      </Section>
      <EffectFields item={item} picture={media.kind !== 'color'} />
      <Timing item={item} />
    </>
  )
}

function CaptionFields() {
  const { doc, edit } = useEditor()
  const all = useTranslations('video')
  const t = useTranslations('video.kanvas.panel')
  const { captions } = doc
  const styled = isStyled(captions.preset) ? captions.preset : null
  const put = (patch: Partial<typeof captions>, tag: string) => edit((now) => ({ ...now, captions: { ...now.captions, ...patch } }), `captions:${tag}`)
  const style = (patch: Partial<TextStyle>, tag: string) => edit((now) => ({ ...now, captions: { ...now.captions, style: { ...now.captions.style, ...patch } } }), `captions:${tag}`)
  return (
    <>
      <LayerOrder id={CAPTIONS_ID} />
      <Letters style={captions.style} change={style}>
        {styled && <WordEffect value={styled} none="plain" onChange={(preset: StyledPreset) => { endGesture(); put({ preset }, gestureTag('preset')) }} />}
        {captions.preset !== 'clean' && captions.preset !== 'plain' && <Ink label={t('highlight')} value={captions.highlight} tag="highlight" onChange={(highlight, tag) => put({ highlight }, tag)} />}
      </Letters>
      <Section title={t('place')}>
        <Dial label={t('height')} min={0.08} max={0.92} step={0.005} value={captions.y} show={percent(captions.y)} reset={0.6} tag="y" onChange={(y, tag) => put({ y }, tag)} />
        {doc.ratio === '9:16' && captions.y > 0.64 && <p role="status" className="rounded-lg bg-amber-50 px-2.5 py-2 text-xs leading-relaxed text-amber-900">{t('covered')}</p>}
        <Dial label={t('perView')} min={1} max={8} value={captions.wordsPerView} tag="perView" onChange={(wordsPerView, tag) => put({ wordsPerView }, tag)} />
        {styled && <Select<Anim> label={t('pageEnter')} value={captions.enter ?? 'none'} options={ANIMS.map((key) => [key, all(`choices.anim.${key}`)] as const)} onChange={(enter) => { endGesture(); put({ enter: enter === 'none' ? undefined : enter }, gestureTag('enter')) }} />}
      </Section>
      <Decor style={captions.style} change={style} open={false} more={!!styled} />
    </>
  )
}

function AudioFields({ item }: { item: AudioItem }) {
  const { edit, openPanel } = useEditor()
  const t = useTranslations('video')
  const set = (change: Partial<AudioItem>, tag: string) => edit((now) => ({ ...now, audio: now.audio.map((one) => one.id === item.id ? { ...one, ...change } : one) }), `${item.id}:${tag}`)
  const fade = (key: 'fadeInMs' | 'fadeOutMs', label: string) =>
    <Dial label={label} min={0} max={Math.min(5000, item.durationMs)} step={100} value={item[key]} show={item[key] ? t('kanvas.seconds', { value: (item[key] / 1000).toFixed(1) }) : t('kanvas.panel.none')} reset={0} tag={key} onChange={(value, tag) => set({ [key]: value }, tag)} />
  const { voice } = item
  return (
    <>
      {voice && (
        <Section title={t('kanvas.panel.sentence')}>
          <p className="rounded-lg bg-zinc-100 px-3 py-2 text-sm leading-relaxed text-ink">{voice.text}</p>
          <p className="text-xs text-ink-muted">{t('kanvas.panel.readBy', { name: VOICES.find((one) => one.name === voice.name)?.label ?? voice.name })}</p>
          <button type="button" className={cx(SECONDARY, 'h-9 w-full')} onClick={() => openPanel('voice')}>{t('kanvas.panel.changeVoice')}</button>
        </Section>
      )}
      <Section title={t('kanvas.panel.loudness')}>
        <Dial label={t('inspector.volume')} min={0} max={2} step={0.01} value={item.volume} show={item.volume ? percent(item.volume) : t('kanvas.panel.muted')} reset={1} tag="volume" onChange={(volume, tag) => set({ volume }, tag)} />
        {item.role === 'music' && <Switch label={t('inspector.duck')} on={item.duck} onChange={(duck) => { endGesture(); set({ duck }, gestureTag('duck')) }} />}
      </Section>
      {item.role !== 'music' && (
        <Section title={t('inspector.effect')} open={!!item.effect}>
          <Select label={t('inspector.effect')} value={item.effect ?? 'none'} options={(['none', ...VOICE_EFFECTS] as const).map((key) => [key, t(`choices.effect.${key}`)] as const)}
            onChange={(effect) => { endGesture(); set({ effect: effect === 'none' ? undefined : effect }, gestureTag('effect')) }} />
        </Section>
      )}
      {item.role === 'music' && <BeatTools item={item} />}
      {item.role === 'voice' && <Section title={t('kanvas.smart.title')} open={false}><PauseTool /></Section>}
      <Section title={t('kanvas.panel.edges')} open={item.role === 'music'}>
        {fade('fadeInMs', t('kanvas.panel.fadeIn'))}
        {fade('fadeOutMs', t('kanvas.panel.fadeOut'))}
      </Section>
      <Timing item={item} />
    </>
  )
}
