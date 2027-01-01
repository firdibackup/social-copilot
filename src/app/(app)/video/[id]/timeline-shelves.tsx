'use client'

import { ArrowUp, Captions, Component as ComponentIcon, GripVertical, Layers, Type } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { KeyboardEvent, RefObject } from 'react'
import { componentOf } from '@/lib/video/engine/components'
import { frameAtOrAfter, itemSpan } from '@/lib/video/engine/arrange'
import { pagesOf } from '@/lib/video/engine/captions'
import { pictureOf } from '@/lib/video/nested'
import { CAPTIONS_ID, moveLane, type Spot } from '@/lib/video/engine/layers'
import { cx, FOCUS } from './controls'
import { useEditor } from './editor-context'
import { Swatch } from './inspector-parts'
import { useMediaName } from './media-name'
import { useCommands } from './timeline-commands'
import { Film, Ghost, Item, Points, type DragState, type Gestures } from './timeline-items'
import { shelves, showsFilm, type Shelf } from './timeline-rows'

const ICON = { overlay: Layers, text: Type, credit: Type, captions: Captions }
const NAME = { overlay: 'overlays', text: 'texts', credit: 'texts', captions: 'captions' } as const
const TONE = {
  overlay: 'border border-(--tone-overlay-line) bg-(--tone-overlay) text-(--tone-overlay-ink)',
  text: 'border border-(--tone-text-line) bg-(--tone-text) text-(--tone-text-ink)',
  captions: 'border border-(--tone-caption-line) bg-(--tone-caption) text-(--tone-caption-ink)',
}

/** Everything over the main track, a row for each layer. The top row is seen in front; rows and items are dragged up and down. */
export function Shelves({ ref, px, label, drag, gestures }: { ref: RefObject<HTMLDivElement | null>; px: number; label: number; drag: DragState | null; gestures: Gestures }) {
  const { doc, files, selection, select, seek, openPanel, openComponent, edit, locked } = useEditor()
  const { newText } = useCommands()
  const t = useTranslations('video.kanvas')
  const tl = useTranslations('video.timeline')
  const layers = useTranslations('video.lapis')
  const nameOf = useMediaName()
  const { rows, height } = shelves(doc)
  const count = rows.filter((row) => row.at !== null).length
  const rowOf = new Map(rows.flatMap((row) => row.ids.map((id) => [id, row] as const)))
  const place = (startMs: number, durationMs: number) => ({ left: startMs * px, width: Math.max(6, durationMs * px - 1) })
  const lane = drag?.lane

  const rowName = ({ kind, ids }: Shelf) => {
    const pictures = kind === 'overlay' ? doc.overlays.filter((item) => ids.includes(item.id)).map(nameOf) : []
    const text = ids.length === 1 && kind === 'text' && doc.texts.find((item) => item.id === ids[0])
    return [...new Set(pictures)].join(', ') || (text ? text.text : '') || tl(NAME[kind])
  }
  const keys = (event: KeyboardEvent, at: number) => {
    const gap = { ArrowUp: at + 2, ArrowDown: at - 1 }[event.key]
    if (gap === undefined || locked) return
    event.preventDefault()
    const to = Math.max(0, Math.min(count - 1, gap > at ? at + 1 : at - 1))
    edit((now) => moveLane(now, at, gap))
    const shelf = event.currentTarget.closest('[data-shelves]')
    requestAnimationFrame(() => shelf?.querySelector<HTMLElement>(`[data-row="${to}"]`)?.focus())
  }

  return (
    <>
      {(count > 1 || doc.clips.length > 1) && (
        <p className="sticky left-0 flex h-4 w-max items-center gap-1 pl-3 text-[11px] text-ink-muted"><ArrowUp size={12} aria-hidden="true" />{layers(count > 1 ? 'hint' : 'liftHint')}</p>
      )}
      <div className="flex" data-shelves="">
        <div style={{ width: label, height }} className="sticky left-0 z-20 shrink-0 border-r border-hairline bg-white before:absolute before:inset-x-0 before:-top-1.5 before:h-1.5 before:bg-white after:absolute after:inset-x-0 after:-bottom-1.5 after:h-1.5 after:bg-white">
          {rows.map((row) => {
            const Icon = ICON[row.kind]
            const name = rowName(row)
            const look = cx('absolute inset-x-0 flex items-center gap-1.5 text-xs font-medium text-ink-muted', label > 40 ? 'pl-3 pr-1' : 'justify-center')
            const inside = <><Icon size={14} className="shrink-0" aria-hidden="true" />{label > 40 && <span className="min-w-0 flex-1 truncate text-left">{name}</span>}</>
            const { at } = row
            if (at === null || count < 2) return <div key={row.kind + row.ids.join()} title={row.kind === 'credit' ? layers('credit') : name} className={look} style={{ top: row.top, height: row.height }}>{inside}</div>
            return (
              <button key={row.kind + row.ids.join()} type="button" data-row={at} disabled={locked} title={layers('dragRow')} aria-label={layers('row', { name, place: count - at, count })}
                onPointerDown={(event) => gestures.pressRow(event, at)} onClick={(event) => { event.stopPropagation(); if (!gestures.dragged()) select(row.ids) }} onKeyDown={(event) => keys(event, at)}
                className={cx(look, 'group/row cursor-grab touch-none hover:bg-zinc-100 hover:text-ink', lane?.row === at && 'bg-accent-soft text-accent-deep', FOCUS)} style={{ top: row.top, height: row.height }}>
                {inside}{label > 40 && <GripVertical size={14} className="shrink-0 opacity-45 group-hover/row:opacity-100" aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        <div ref={ref} role="group" aria-label={layers('title')} className="relative flex-1" style={{ height }}>
          {lane && <Landing spot={lane.spot} rows={rows} />}
          {lane?.row !== undefined && rows.filter((row) => row.at === lane.row).map((row) => <span key="row" aria-hidden="true" className="absolute inset-x-0 rounded-md bg-accent/10" style={{ top: row.top, height: row.height }} />)}

          {doc.overlays.map((item) => {
            const row = rowOf.get(item.id)!
            const film = showsFilm(item)
            const { width } = place(item.startMs, item.durationMs)
            return (
              <Item key={item.id} id={item.id} name={nameOf(item)} startMs={item.startMs} lengthMs={item.durationMs} {...place(item.startMs, item.durationMs)} top={row.top} height={row.height} look={TONE.overlay} faded={lane?.id === item.id}
                open={componentOf(doc, item.id) ? () => openComponent(item.id) : undefined} gestures={gestures}>
                {film && <Film media={item.media} file={files[pictureOf(item.media)?.assetId ?? '']} width={width} height={row.height} msPerPx={1 / px} />}
                <span className={cx('flex items-center gap-1.5 px-2.5 leading-4', film && 'absolute inset-x-0 top-0 bg-(--tone-overlay)')}><Swatch media={item.media} />{item.media.kind === 'group' && <ComponentIcon size={12} className="shrink-0" aria-hidden="true" />}<span className="truncate">{nameOf(item)}</span></span>
              </Item>
            )
          })}
          {doc.texts.map((item) => {
            const row = rowOf.get(item.id)!
            return (
              <Item key={item.id} id={item.id} name={t('textName', { text: item.text })} startMs={item.startMs} lengthMs={item.durationMs} {...place(item.startMs, item.durationMs)} top={row.top} height={row.height} look={TONE.text} faded={lane?.id === item.id} gestures={gestures}>
                <span className="block truncate px-2.5 leading-4">{item.text}</span>
              </Item>
            )
          })}
          {[...doc.overlays, ...doc.texts].map((item) => {
            const row = rowOf.get(item.id)!
            return selection.includes(item.id) && <Points key={item.id} startMs={item.startMs} frames={item.keyframes} px={px} top={row.top + row.height} />
          })}

          {(doc.captions.on ? pagesOf(doc.captions) : []).map((page) => {
            const text = page.words.map((word) => word.text).join(' ')
            const on = selection.includes(CAPTIONS_ID)
            return (
              <button key={`${page.startMs}-${text}`} type="button" data-item="" aria-pressed={on} aria-label={t('subtitleName', { text })}
                onPointerDown={(event) => gestures.press(event, CAPTIONS_ID)} onContextMenu={(event) => gestures.menu(event, CAPTIONS_ID)}
                onClick={(event) => { event.stopPropagation(); if (gestures.dragged()) return; select(CAPTIONS_ID); openPanel('captions'); seek(frameAtOrAfter(page.startMs)) }}
                className={cx('absolute truncate rounded-md px-1.5 text-left text-[11px] font-medium', TONE.captions, on && 'outline-2 outline-accent', lane?.id === CAPTIONS_ID && 'opacity-40', FOCUS)}
                style={{ ...place(page.startMs, page.endMs - page.startMs), top: rowOf.get(CAPTIONS_ID)?.top, height: rowOf.get(CAPTIONS_ID)?.height, touchAction: on ? 'none' : 'pan-x pan-y' }}>{text}</button>
            )
          })}
          {rows.map((row) => {
            if (row.kind === 'captions' && !(row.ids.length && doc.captions.on)) return <Ghost key="captions" top={row.top} height={row.height} onClick={() => openPanel('captions')}>{t(row.ids.length ? 'captionsOff' : 'addCaption')}</Ghost>
            return !row.ids.length && <Ghost key={row.kind} top={row.top} height={row.height} onClick={newText}>{t('addText')}</Ghost>
          })}
          {lane?.id && lane.spot && lane.id !== CAPTIONS_ID && <Carried id={lane.id} y={lane.y} startMs={lane.startMs} place={place} />}
        </div>
      </div>
    </>
  )
}

/** Where what is carried would land: a line between two rows, or the row it joins. */
function Landing({ spot, rows }: { spot: Spot | null; rows: readonly Shelf[] }) {
  if (!spot) return null
  if ('onto' in spot) return rows.filter((row) => row.at === spot.onto).map((row) => <span key="onto" aria-hidden="true" className="pointer-events-none absolute inset-x-0 rounded-md bg-accent/15 ring-1 ring-accent" style={{ top: row.top, height: row.height }} />)
  const under = rows.find((row) => row.at === spot.gap)
  const over = rows.find((row) => row.at === spot.gap - 1)
  // With no layer yet it lands right over the clips.
  const last = under ?? (over ? undefined : rows.at(-1))
  return <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-20 h-[3px] rounded-full bg-accent" style={{ top: last ? last.top + last.height + 1.5 : (over?.top ?? 0) - 4.5 }} />
}

/** The item under the pointer, while its own place stays marked. */
function Carried({ id, y, startMs, place }: { id: string; y: number; startMs?: number; place: (startMs: number, durationMs: number) => { left: number; width: number } }) {
  const { doc } = useEditor()
  const span = itemSpan(doc, id)
  return span && <span aria-hidden="true" className="pointer-events-none absolute z-20 h-7 -translate-y-1/2 rounded-md border-2 border-accent bg-accent/25 shadow-lg" style={{ ...place(startMs ?? span.startMs, span.endMs - span.startMs), top: y }} />
}
