'use client'

import { useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Bold, ChevronDown, ChevronUp, Copy, Italic, TextAlignCenter, TextAlignEnd, TextAlignStart, Trash2 } from 'lucide-react'
import { FontPicker } from '@/components/font-picker'
import { LAYER_LIMITS, type Layer, type Reorder } from '@/lib/layer-doc'
import { isLineKind } from '@/lib/shape-paths'

const BAR = 'pointer-events-auto flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl border border-hairline bg-white p-1 shadow-[0_6px_20px_-8px_rgba(23,24,39,0.28)]'
const TOOL = 'inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-lg px-1.5 text-sm text-ink hover:bg-zinc-100 aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:opacity-40'
const SEP = <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-hairline" />

/** A number that commits on Enter or blur, clamped to its range. */
function NumberField({ label, value, min, max, onCommit, className = 'w-16' }: {
  label: string; value: number; min: number; max: number; onCommit: (value: number) => void; className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    const next = Number(draft.replace(',', '.'))
    setDraft(null)
    if (Number.isFinite(next)) onCommit(Math.min(max, Math.max(min, Math.round(next * 10) / 10)))
  }
  return <input aria-label={label} title={label} inputMode="decimal" value={draft ?? String(Math.round(value * 10) / 10)}
    onChange={event => setDraft(event.target.value)} onBlur={commit}
    onKeyDown={event => { if (event.key === 'Enter') { commit(); event.currentTarget.blur() } if (event.key === 'Escape') setDraft(null) }}
    className={`h-8 rounded-lg border border-hairline bg-white px-2 text-center text-sm tabular-nums focus:border-accent focus:outline-none ${className}`} />
}

/** A colour swatch over the native picker. */
function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  return <label title={label} className={`${TOOL} cursor-pointer`}>
    <span aria-hidden="true" className="size-5 rounded-md border border-black/10" style={{ background: value }} />
    <input type="color" aria-label={label} value={value.toLowerCase()} onChange={event => onChange(event.target.value.toUpperCase())} className="sr-only" />
  </label>
}

/** A solid colour replaces a gradient fill, as in the panel's colour picker. */
const solid = <T extends Layer>(layer: T, change: Partial<T>): T => {
  const next = { ...layer, ...change }
  if ('gradient' in next) delete next.gradient
  return next
}

/**
 * The floating bar over the canvas for the selected layer, as in Canva: what fits the layer on the left; Posisi,
 * duplicate, forward / backward and delete on the right. Every change goes through `onChange` (one undo step each).
 */
export function LayerToolbar({ layer, page, canDuplicate, onChange, onReorder, onDuplicate, onRemove }: {
  layer: Layer
  page: { width: number; height: number }
  canDuplicate: boolean
  onChange: (change: (layer: Layer) => Layer, key?: string) => void
  onReorder: (to: Reorder) => void
  onDuplicate: () => void
  onRemove: () => void
}) {
  const t = useTranslations('editor.designEditor')
  const orders = useTranslations('editor.layerEditor.orders')
  const [position, setPosition] = useState(false)
  const locked = Boolean(layer.locked)
  let tools: ReactNode = null
  if (layer.kind === 'text') {
    const text = (change: Partial<Extract<Layer, { kind: 'text' }>>) => onChange(current => current.kind === 'text' ? { ...current, ...change } : current)
    tools = <>
      <div className="w-44 shrink-0"><FontPicker label={<span className="sr-only">{t('font')}</span>} labelClassName="sr-only" value={layer.font}
        onChange={font => text({ font })} className="h-8 text-sm" /></div>
      <NumberField label={t('size')} value={layer.size} min={LAYER_LIMITS.size.min} max={LAYER_LIMITS.size.max} onCommit={size => text({ size })} className="w-14" />
      {SEP}
      <button type="button" className={TOOL} aria-label={t('bold')} title={t('bold')} aria-pressed={layer.weight >= 700}
        onClick={() => text({ weight: layer.weight >= 700 ? 400 : 700 })}><Bold size={16} aria-hidden="true" /></button>
      <button type="button" className={TOOL} aria-label={t('italic')} title={t('italic')} aria-pressed={Boolean(layer.italic)}
        onClick={() => text({ italic: !layer.italic })}><Italic size={16} aria-hidden="true" /></button>
      <button type="button" className={`${TOOL} text-xs font-bold`} aria-label={t('uppercase')} title={t('uppercase')} aria-pressed={Boolean(layer.uppercase)}
        onClick={() => text({ uppercase: !layer.uppercase })}>Aa</button>
      <ColorField label={t('color')} value={layer.color} onChange={color => onChange(current => current.kind === 'text' ? solid(current, { color }) : current, 'toolbar-color')} />
      {SEP}
      {(['left', 'center', 'right'] as const).map(align => {
        const Icon = { left: TextAlignStart, center: TextAlignCenter, right: TextAlignEnd }[align]
        return <button key={align} type="button" className={TOOL} aria-label={t(`alignNames.${align}`)} title={t(`alignNames.${align}`)}
          aria-pressed={layer.align === align} onClick={() => text({ align })}><Icon size={16} aria-hidden="true" /></button>
      })}
    </>
  } else if (layer.kind === 'shape' || layer.kind === 'path') {
    const filled = layer.kind === 'shape' ? !isLineKind(layer.shape) : layer.fill
    tools = <>
      {filled && <ColorField label={t('fill')} value={layer.color}
        onChange={color => onChange(current => current.kind === 'shape' || current.kind === 'path' ? solid(current, { color }) : current, 'toolbar-fill')} />}
      {(layer.strokeWidth > 0 || !filled) && <ColorField label={t('color')} value={layer.strokeColor}
        onChange={strokeColor => onChange(current => current.kind === 'shape' || current.kind === 'path' ? { ...current, strokeColor } : current, 'toolbar-stroke')} />}
      {layer.kind === 'shape' && layer.shape === 'rect' && <>
        <span className="px-1 text-xs text-ink-muted">{t('radius')}</span>
        <NumberField label={t('radius')} value={layer.radius} min={0} max={1000} className="w-14"
          onCommit={radius => onChange(current => current.kind === 'shape' ? { ...current, radius } : current)} />
      </>}
    </>
  } else if (layer.kind === 'frame' && layer.shape === 'rect') {
    tools = <>
      <span className="px-1 text-xs text-ink-muted">{t('radius')}</span>
      <NumberField label={t('radius')} value={layer.radius} min={0} max={1000} className="w-14"
        onCommit={radius => onChange(current => current.kind === 'frame' ? { ...current, radius } : current)} />
    </>
  }
  const box = (change: Partial<Pick<Layer, 'x' | 'y' | 'w' | 'h' | 'rotation'>>) => onChange(current => ({ ...current, ...change }) as Layer)
  return <div className="pointer-events-none flex max-w-full flex-col items-center gap-2">
    <div role="toolbar" aria-label={t('toolbar')} className={BAR}>
      {tools && <fieldset disabled={locked} className="m-0 flex items-center gap-0.5 border-0 p-0">{tools}</fieldset>}
      {tools && SEP}
      <button type="button" className={TOOL} aria-expanded={position} aria-pressed={position} onClick={() => setPosition(open => !open)}>{t('position')}</button>
      <button type="button" className={TOOL} aria-label={t('duplicate')} title={t('duplicate')} disabled={!canDuplicate} onClick={onDuplicate}><Copy size={16} aria-hidden="true" /></button>
      <button type="button" className={TOOL} aria-label={orders('forward')} title={orders('forward')} disabled={locked} onClick={() => onReorder('forward')}><ChevronUp size={16} aria-hidden="true" /></button>
      <button type="button" className={TOOL} aria-label={orders('backward')} title={orders('backward')} disabled={locked} onClick={() => onReorder('backward')}><ChevronDown size={16} aria-hidden="true" /></button>
      <button type="button" className={`${TOOL} text-red-600`} aria-label={t('delete')} title={t('delete')} disabled={locked} onClick={onRemove}><Trash2 size={16} aria-hidden="true" /></button>
    </div>
    {position && <fieldset disabled={locked} className={`${BAR} m-0 gap-2 px-3 py-2`}>
      {(['x', 'y', 'w', 'h'] as const).map(key => <label key={key} className="flex items-center gap-1 text-xs text-ink-muted">{t(key)}
        <NumberField label={t(key)} value={layer[key]} min={key === 'w' || key === 'h' ? LAYER_LIMITS.minBox : -(key === 'x' ? page.width : page.height)}
          max={key === 'x' || key === 'w' ? page.width * 2 : page.height * 2} onCommit={value => box({ [key]: value })} /></label>)}
      <label className="flex items-center gap-1 text-xs text-ink-muted">∠
        <NumberField label={t('rotation')} value={layer.rotation ?? 0} min={-360} max={360} onCommit={rotation => box({ rotation })} className="w-14" /></label>
      <label className="flex items-center gap-1 text-xs text-ink-muted">{t('opacity')}
        <input type="range" min={LAYER_LIMITS.opacity.min * 100} max={100} value={Math.round((layer.opacity ?? 1) * 100)} aria-label={t('opacity')}
          onChange={event => onChange(current => ({ ...current, opacity: Number(event.target.value) / 100 }) as Layer, 'toolbar-opacity')} className="w-24 accent-accent" /></label>
    </fieldset>}
  </div>
}
