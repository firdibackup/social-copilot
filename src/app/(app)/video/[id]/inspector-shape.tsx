'use client'

import { ArrowDownToLine, ArrowUpToLine } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { isLineKind, STROKE_DASHES, type ShapeKind, type StrokeDash } from '@/lib/shape-paths'
import type { Media, Overlay, Shape } from '@/lib/video/doc'
import { LINE_WIDTH, SHAPE_GROUPS } from '@/lib/video/shapes'
import { cx, percent, SECONDARY, Select, Switch } from './controls'
import { useEditor } from './editor-context'
import { Dial, endGesture, gestureTag, Ink, Section } from './inspector-parts'

const KINDS: readonly ShapeKind[] = SHAPE_GROUPS.flatMap(({ kinds }) => kinds)

/** What a colour layer looks like: its shape, its fill and its outline. */
export function ShapeFields({ item, media, change }: { item: Overlay; media: Extract<Media, { kind: 'color' }>; change: (patch: Partial<Overlay>, tag: string) => void }) {
  const t = useTranslations('video')
  // A layer from before the shapes is a rectangle.
  const shape: Shape = item.shape ?? { kind: 'rect' }
  const { kind, hollow, line } = shape
  const open = isLineKind(kind)
  const once = (patch: Partial<Overlay>) => { endGesture(); change(patch, gestureTag('shape')) }
  const outline = (patch: Partial<NonNullable<Shape['line']>>, tag: string) => change({ shape: { ...shape, line: { width: LINE_WIDTH, ...line, ...patch } } }, tag)
  const reshape = (next: ShapeKind) => {
    const was = line ?? { width: LINE_WIDTH }
    // An arrow is all line; the thin one of another shape would leave little of it.
    once({ shape: isLineKind(next) ? { kind: next, line: { width: Math.max(was.width, LINE_WIDTH), dash: was.dash } } : { kind: next, ...(!open && { hollow, line }) } })
  }
  return (
    <Section title={t('kanvas.panel.shape')}>
      <Select<ShapeKind> label={t('bentuk.kind')} value={kind} options={KINDS.map((key) => [key, t(`choices.shape.${key}`)] as const)} onChange={reshape} />
      {!open && <Switch label={t('bentuk.fill')} on={!hollow} onChange={(on) => once({ shape: { ...shape, hollow: on ? undefined : true, line: on ? line : line ?? { width: LINE_WIDTH, color: media.color } } })} />}
      {!hollow && (
        <>
          <Ink label={t('inspector.color')} value={media.color} tag="color" onChange={(color, tag) => change({ media: { ...media, color } }, tag)} />
          <Switch label={t('kanvas.panel.gradient')} on={!!media.to} onChange={(on) => once({ media: { ...media, to: on ? '#ff5ca8' : undefined } })} />
          {media.to && <Ink label={t('kanvas.panel.gradientColor')} value={media.to} tag="to" onChange={(to, tag) => change({ media: { ...media, to } }, tag)} />}
        </>
      )}
      {kind === 'rect' && <Dial label={t('inspector.radius')} min={0} max={0.3} step={0.005} value={item.radius} show={percent(item.radius)} reset={0} tag="radius" onChange={(radius, tag) => change({ radius }, tag)} />}
      {!open && !hollow && <Switch label={t('inspector.stroke')} on={!!line} onChange={(on) => once({ shape: { ...shape, line: on ? { width: LINE_WIDTH, color: '#171827' } : undefined } })} />}
      {line && (
        <>
          {!open && <Ink label={t('kanvas.panel.strokeColor')} value={line.color ?? media.color} tag="lineColor" onChange={(color, tag) => outline({ color }, tag)} />}
          <Dial label={t('kanvas.panel.strokeWidth')} min={0.001} max={0.06} step={0.001} value={line.width} show={String(Math.round(line.width * 1000))} reset={LINE_WIDTH} tag="lineWidth" onChange={(width, tag) => outline({ width }, tag)} />
          <Select<StrokeDash | 'solid'> label={t('bentuk.dash')} value={line.dash ?? 'solid'} options={(['solid', ...STROKE_DASHES] as const).map((key) => [key, t(`choices.dash.${key}`)] as const)}
            onChange={(dash) => { endGesture(); outline({ dash: dash === 'solid' ? undefined : dash }, gestureTag('dash')) }} />
        </>
      )}
    </Section>
  )
}

/** Which layer lies on which: a new one starts in front of the others. */
export function Order({ id }: { id: string }) {
  const { doc, edit, locked } = useEditor()
  const t = useTranslations('video.bentuk')
  const at = doc.overlays.findIndex((item) => item.id === id)
  const put = (front: boolean) => edit((now) => {
    const rest = now.overlays.filter((item) => item.id !== id)
    const own = now.overlays.filter((item) => item.id === id)
    return { ...now, overlays: front ? [...rest, ...own] : [...own, ...rest] }
  })
  if (doc.overlays.length < 2) return null
  return (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" disabled={locked || at === doc.overlays.length - 1} onClick={() => put(true)} className={cx(SECONDARY, 'h-9 px-2')}><ArrowUpToLine size={15} aria-hidden="true" />{t('front')}</button>
      <button type="button" disabled={locked || at === 0} onClick={() => put(false)} className={cx(SECONDARY, 'h-9 px-2')}><ArrowDownToLine size={15} aria-hidden="true" />{t('back')}</button>
    </div>
  )
}
