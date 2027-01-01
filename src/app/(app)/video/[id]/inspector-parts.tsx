'use client'

import { AlignCenter, AlignLeft, AlignRight, ChevronDown } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useId, useState, type ReactNode } from 'react'
import { FontPicker } from '@/components/font-picker'
import { BUBBLES, type Look, type Overlay, type TextStyle } from '@/lib/video/doc'
import { boxForm, boxShown, isAutoShade, isSoft, PLAIN_RADIUS, reformBox, setAutoShade, switchBox, type BoxForm } from '@/lib/video/engine/soft'
import { Color, cx, FOCUS, percent, Select, Slider, Switch } from './controls'

/** One drag, one typed line or one colour pick is one undo step: the number moves on when it ends. */
let gesture = 0
export const endGesture = () => { gesture += 1 }
export const gestureTag = (tag: string) => `${tag}:${gesture}`

/** A part of the panel that folds away. */
export function Section({ title, children, open: start = true, aside }: { title: string; children: ReactNode; open?: boolean; aside?: ReactNode }) {
  const [open, setOpen] = useState(start)
  return (
    <section className="border-b border-hairline px-4 py-3 last:border-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 flex-1">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={cx('flex min-h-7 w-full items-center gap-1 rounded text-left text-[13px] font-semibold text-ink', FOCUS)}>
            <ChevronDown size={15} aria-hidden="true" className={cx('-ml-1 text-ink-muted', !open && '-rotate-90')} />{title}
          </button>
        </h3>
        {aside}
      </div>
      {open && <div className="mt-2.5 space-y-3">{children}</div>}
    </section>
  )
}

/** A slider that goes back to `reset` on a double click. */
export function Dial({ reset, onChange, tag, ...rest }: { label: string; value: number; min: number; max: number; step?: number; show?: string; reset?: number; tag: string; onChange: (value: number, tag: string) => void }) {
  return (
    <div onDoubleClick={(event) => {
      if (reset === undefined || (event.target as HTMLInputElement).type !== 'range' || rest.value === reset) return
      endGesture()
      onChange(reset, gestureTag(tag))
    }}>
      <Slider {...rest} onChange={(value) => onChange(value, gestureTag(tag))} onDone={endGesture} />
    </div>
  )
}

/** A colour, one undo step for each time the picker is opened. */
export function Ink({ label, value, tag, onChange }: { label: string; value: string; tag: string; onChange: (value: string, tag: string) => void }) {
  return <div onBlur={endGesture}><Color label={label} value={value} onChange={(next) => onChange(next, gestureTag(tag))} /></div>
}

type Change = (patch: Partial<TextStyle>, tag: string) => void

/** Font, size, colour and alignment of a text or of the captions. */
export function Letters({ style, change, children }: { style: TextStyle; change: Change; children?: ReactNode }) {
  const t = useTranslations('video')
  const id = useId()
  return (
    <Section title={t('kanvas.panel.letters')}>
      <FontPicker label={t('inspector.font')} labelClassName="mb-1 block text-xs text-ink-muted" value={style.font} onChange={(font) => { endGesture(); change({ font }, gestureTag('font')) }} className="h-9 w-full rounded-lg border border-hairline bg-white px-2 text-sm" />
      <Dial label={t('kanvas.panel.letterSize')} min={0.02} max={0.3} step={0.002} value={style.size} show={String(Math.round(style.size * 1080))} tag="size" onChange={(size, tag) => change({ size }, tag)} />
      <Ink label={t('kanvas.panel.letterColor')} value={style.color} tag="color" onChange={(color, tag) => change({ color }, tag)} />
      {children}
      <div role="group" aria-label={t('inspector.align')} className="flex gap-1">
        {([['left', AlignLeft], ['center', AlignCenter], ['right', AlignRight]] as const).map(([align, Icon]) => (
          <button key={align} type="button" aria-label={t(`inspector.${align}`)} title={t(`inspector.${align}`)} aria-pressed={style.align === align} onClick={() => { endGesture(); change({ align }, gestureTag('align')) }}
            className={cx('flex h-9 flex-1 items-center justify-center rounded-lg', style.align === align ? 'bg-accent-soft text-accent-deep' : 'bg-zinc-100 text-ink-muted hover:text-ink', FOCUS)}><Icon size={16} aria-hidden="true" /></button>
        ))}
        <button type="button" aria-pressed={style.uppercase} onClick={() => { endGesture(); change({ uppercase: !style.uppercase }, gestureTag('uppercase')) }}
          className={cx('h-9 flex-[1.6] rounded-lg text-xs font-semibold', style.uppercase ? 'bg-accent-soft text-accent-deep' : 'bg-zinc-100 text-ink-muted hover:text-ink', FOCUS)} id={id}>{t('kanvas.panel.caps')}</button>
      </div>
      <Switch label={t('inspector.bold')} on={style.weight >= 700} onChange={(on) => { endGesture(); change({ weight: on ? 800 : 400 }, gestureTag('weight')) }} />
      <Switch label={t('inspector.italic')} on={style.italic} onChange={(italic) => { endGesture(); change({ italic }, gestureTag('italic')) }} />
    </Section>
  )
}

/** Outline, shadow and the box behind the words; `more` for what only texts and the styled subtitles are drawn with. */
export function Decor({ style, change, open, more }: { style: TextStyle; change: Change; open: boolean; more?: boolean }) {
  const t = useTranslations('video')
  const { stroke, box } = style
  const once = (patch: Partial<TextStyle>) => { endGesture(); change(patch, gestureTag('decor')) }
  return (
    <Section title={t('kanvas.panel.decor')} open={open}>
      <Switch label={t('inspector.stroke')} on={stroke !== null} onChange={(on) => once({ stroke: on ? { color: '#171827', width: 0.006 } : null })} />
      {stroke && (
        <>
          <Ink label={t('kanvas.panel.strokeColor')} value={stroke.color} tag="strokeColor" onChange={(color, tag) => change({ stroke: { ...stroke, color } }, tag)} />
          <Dial label={t('kanvas.panel.strokeWidth')} min={0.001} max={0.02} step={0.001} value={stroke.width} show={String(Math.round(stroke.width * 1000))} tag="strokeWidth" onChange={(width, tag) => change({ stroke: { ...stroke, width } }, tag)} />
        </>
      )}
      <Switch label={t('inspector.shadow')} on={style.shadow} onChange={(shadow) => once({ shadow })} />
      {more && (
        <>
          <Switch label={t('kanvas.panel.gradient')} on={!!style.gradient} onChange={(on) => once({ gradient: on ? '#ff5ca8' : undefined })} />
          {style.gradient && <Ink label={t('kanvas.panel.gradientColor')} value={style.gradient} tag="gradient" onChange={(gradient, tag) => change({ gradient }, tag)} />}
          <Switch label={t('kanvas.panel.glow')} on={!!style.glow} onChange={(on) => once({ glow: on ? '#7c5cff' : undefined })} />
          {style.glow && <Ink label={t('kanvas.panel.glowColor')} value={style.glow} tag="glow" onChange={(glow, tag) => change({ glow }, tag)} />}
        </>
      )}
      <Switch label={t('inspector.box')} on={boxShown(box)} onChange={(on) => once({ box: switchBox(box, on) })} />
      {box && boxShown(box) && (
        <>
          <Select<BoxForm> label={t('kanvas.panel.boxShape')} value={boxForm(box)} onChange={(form) => once({ box: reformBox(box, form) })}
            options={[['plain', t('kanvas.panel.boxPlain')] as const, ['soft', t('kanvas.panel.boxSoft')] as const, ...(more ? BUBBLES : []).map((key) => [key, t(`choices.bubble.${key}`)] as const)]} />
          {isSoft(box) && <p className="text-xs leading-relaxed text-ink-muted">{t('kanvas.panel.boxSoftHint')}</p>}
          {boxForm(box) === 'plain' && <Dial label={t('inspector.radius')} min={0} max={0.1} step={0.002} value={box.radius} show={percent(box.radius)} reset={PLAIN_RADIUS} tag="boxRadius" onChange={(radius, tag) => change({ box: { ...box, radius } }, tag)} />}
          <Ink label={t('kanvas.panel.boxColor')} value={box.color} tag="boxColor" onChange={(color, tag) => change({ box: { ...box, color } }, tag)} />
          {isSoft(box) && (
            <div>
              <Switch label={t('kanvas.panel.boxAuto')} on={isAutoShade(box)} onChange={(auto) => once({ box: setAutoShade(box, auto) })} />
              <p className="text-xs leading-relaxed text-ink-muted">{t('kanvas.panel.boxAutoHint')}</p>
            </div>
          )}
          {!isAutoShade(box) && <Dial label={t('kanvas.panel.boxOpacity')} min={0.1} max={1} step={0.05} value={box.opacity} show={percent(box.opacity)} tag="boxOpacity" onChange={(opacity, tag) => change({ box: { ...box, opacity, auto: false } }, tag)} />}
        </>
      )}
    </Section>
  )
}

/** Brightness, contrast and saturation of a clip or layer. */
export function LookDials({ look, change }: { look: Look; change: (look: Look, tag: string) => void }) {
  const t = useTranslations('video.inspector')
  return (['brightness', 'contrast', 'saturation'] as const).map((key) =>
    <Dial key={key} label={t(key)} min={-100} max={100} value={look[key]} reset={0} tag={key} onChange={(value, tag) => change({ ...look, [key]: value }, tag)} />)
}

/** The colour of a shape, so that three boxes can be told apart in a list. */
export function Swatch({ media }: { media: Overlay['media'] }) {
  return media.kind === 'color' && <span aria-hidden="true" style={{ background: media.color }} className="size-2.5 shrink-0 rounded-sm border border-white/60" />
}
