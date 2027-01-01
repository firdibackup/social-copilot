'use client'

/** What is done on the picture itself: pick, move, resize, turn and type. Drawn over the canvas, never into it. */
import { useTranslations } from 'next-intl'
import { useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cssFamily } from '@/lib/google-fonts'
import { assetIdOf, textUnit, VIDEO_SIZES, type Clip, type Overlay, type TextItem, type VideoDoc } from '@/lib/video/doc'
import { keyframed } from '@/lib/video/engine/anim'
import { hitBox, insideBox, type Box } from '@/lib/video/engine/boxes'
import { CAPTIONS_ID } from '@/lib/video/engine/layers'
import { focusBy, rotateBy, scaleBy, sizeBy, snapBox, widthBy, type Point } from '@/lib/video/engine/drag'
import { setTransform } from '@/lib/video/engine/keyframes'
import { SAFE } from '@/lib/video/presets'
import { cx } from './controls'
import { useEditor } from './editor-context'
import { useModKey } from './shortcuts'
import { useCommands } from './timeline-commands'
import { ContextMenu, useLayerEntries } from './timeline-menu'
import { pinnedDoc, seenText, useBoxes } from './use-boxes'
import { usePlayhead } from './use-player'

/** Screen pixels: how far a press moves before it is a drag, and how close an edge sticks to a line. */
const SLOP = 3
const STICK = 6
const clamp01 = (value: number) => Math.min(0.95, Math.max(0.05, value))

type Mode = 'move' | 'scale' | 'rotate' | 'width' | 'wide' | 'high'
interface Gesture {
  mode: Mode
  box: Box
  /** Everything that moves along. */
  ids: readonly string[]
  from: Point
  /** The document when the pointer went down: every step is worked out from it. */
  start: VideoDoc
  atMs: number
  side: -1 | 1
  moved: boolean
  told: boolean
  tag: string
}
type Moving = Overlay | TextItem

const movingIn = (doc: VideoDoc): Moving[] => [...doc.overlays, ...doc.texts]

export function CanvasLayer({ safe }: { safe: boolean }) {
  const editor = useEditor()
  const { doc, latest, edit, playhead, state, pause, selection, selectedId, select, toggleSelected, openComponent, files, say } = editor
  const t = useTranslations('video.kanvas')
  const ms = usePlayhead(playhead)
  const boxes = useBoxes(doc, ms, state !== 'playing')
  const layer = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const strokes = useRef(0)
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null })
  const [typing, setTyping] = useState<{ id: string; tag: string } | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; id: string; home: Element } | null>(null)
  const commands = useCommands()
  const layerEntries = useLayerEntries()
  const mod = useModKey()
  const { width: W, height: H } = VIDEO_SIZES[doc.ratio]
  const zone = doc.ratio === '9:16' ? SAFE : null

  const toVideo = (event: { clientX: number; clientY: number }) => {
    const rect = layer.current!.getBoundingClientRect()
    return { x: ((event.clientX - rect.left) * W) / rect.width, y: ((event.clientY - rect.top) * H) / rect.height, perPx: W / rect.width }
  }

  const begin = (event: PointerEvent, mode: Mode, box: Box, ids: readonly string[], side: -1 | 1 = 1) => {
    const { x, y } = toVideo(event)
    layer.current!.setPointerCapture(event.pointerId)
    gesture.current = { mode, box, ids, side, from: { x, y }, start: latest(), atMs: playhead.get(), moved: false, told: false, tag: `canvas:${++strokes.current}` }
  }

  const down = (event: PointerEvent) => {
    if (event.button !== 0 || typing) return
    event.preventDefault()
    layer.current!.focus({ preventScroll: true })
    if (state === 'playing') { pause(); return }
    const at = toVideo(event)
    // The selected item wins over what lies on it; the clip fills the frame and never does.
    const own = boxes.find((box) => box.id === selectedId && box.kind !== 'clip' && insideBox(box, at.x, at.y))
    const hit = own ?? hitBox(boxes, at.x, at.y)
    if (event.shiftKey || event.metaKey || event.ctrlKey) { if (hit) toggleSelected(hit.id); return }
    if (!hit) return select(null)
    const several = selection.includes(hit.id) && selection.length > 1
    if (!several) select(hit.id)
    begin(event, 'move', hit, several && (hit.kind === 'text' || hit.kind === 'overlay') ? selection : [hit.id])
  }

  /** The menu of what lies under the pointer. A long press on a phone is a drag, not a menu. */
  const openMenu = (event: MouseEvent) => {
    if (typing) return
    event.preventDefault()
    if ((event.nativeEvent as globalThis.PointerEvent).pointerType === 'touch') return
    const at = toVideo(event)
    const hit = boxes.find((box) => box.id === selectedId && box.kind !== 'clip' && insideBox(box, at.x, at.y)) ?? hitBox(boxes, at.x, at.y)
    if (!hit || hit.kind === 'clip') return
    if (!selection.includes(hit.id)) select(hit.id)
    // Outside the picture's own box, which would hold a fixed menu inside itself.
    setMenu({ x: event.clientX, y: event.clientY, id: hit.id, home: layer.current!.closest('.video-editor')! })
  }

  /** A press on one of the grips; which one is written on it. */
  const grab = (event: PointerEvent) => {
    const grip = (event.target as Element).closest<HTMLElement>('[data-grip]')?.dataset.grip
    if (event.button !== 0 || !grip || !lead) return
    event.preventDefault()
    event.stopPropagation()
    const [mode, side] = grip.split(':')
    begin(event, mode as Mode, lead, [lead.id], side === '-1' ? -1 : 1)
  }

  /** Changes texts and overlays by id; says so once when an item can't hold another point. */
  const change = (now: Gesture, patch: (item: Moving) => Moving | null) => {
    let full = false
    const put = <T extends Moving>(item: T): T => {
      if (!now.ids.includes(item.id)) return item
      const from = movingIn(now.start).find((one) => one.id === item.id)
      const next = from && patch(from)
      if (next === null) full = true
      return next ? { ...item, transform: next.transform, keyframes: next.keyframes, ...('text' in next && { width: next.width, style: next.style, pinned: next.pinned }), ...('media' in next && { width: next.width, height: next.height }) } : item
    }
    edit((before) => {
      // A moved item of a card takes its whole card out of the 9:16 design, as `now.start` already has it.
      const from = now.mode === 'rotate' ? before : pinnedDoc(before, now.ids)
      return { ...from, overlays: from.overlays.map(put), texts: from.texts.map(put) }
    }, now.tag)
    if (full && !now.told) { now.told = true; say(t('maxPoints'), 'bad') }
  }

  const move = (event: PointerEvent) => {
    const now = gesture.current
    if (!now) return
    const at = toVideo(event)
    const dx = at.x - now.from.x
    const dy = at.y - now.from.y
    if (!now.moved && Math.hypot(dx, dy) < SLOP * at.perPx) return
    // A text that is moved or resized stays where the owner puts it, starting from where it is seen.
    if (!now.moved && now.mode !== 'rotate') now.start = pinnedDoc(now.start, now.ids)
    now.moved = true
    const { box } = now
    const origin = { x: box.x, y: box.y }
    const local = (item: Moving) => now.atMs - item.startMs

    if (now.mode === 'scale') return change(now, (item) => setTransform(item, { scale: scaleBy(box.scale, origin, now.from, at) }, local(item)))
    if (now.mode === 'rotate') return change(now, (item) => setTransform(item, { rotation: rotateBy(box.rotation, origin, now.from, at, event.shiftKey) }, local(item)))
    if (now.mode === 'wide' || now.mode === 'high') {
      const [axis, whole] = now.mode === 'wide' ? ['width', W] as const : ['height', H] as const
      const pulled = sizeBy(box, axis, now.side, dx, dy, whole * 0.01)
      return change(now, (item) => {
        const rest = keyframed(item.transform, item.keyframes, local(item))
        return setTransform({ ...item, [axis]: pulled.size / whole }, { x: rest.x + pulled.dx / W, y: rest.y + pulled.dy / H }, local(item))
      })
    }
    if (now.mode === 'width') return change(now, (item) => ({ ...item, width: widthBy(box, now.side, dx, dy, W) }))

    if (box.kind === 'clip') {
      const clip = now.start.clips.find((one) => one.id === box.id)
      const picture = clip && files[assetIdOf(clip.media) ?? '']
      if (!clip || !picture) return
      const focus = focusBy(clip, picture, dx, dy, W, H)
      edit((before) => ({ ...before, clips: before.clips.map((one): Clip => (one.id === clip.id ? { ...one, focus } : one)) }), now.tag)
      return
    }
    const free = event.metaKey || event.ctrlKey
    const snapped = free ? { dx, dy, guideX: null, guideY: null } : snapBox(box, dx, dy, { W, H, threshold: STICK * at.perPx, safe: box.kind === 'captions' ? null : zone })
    if (box.kind === 'captions') {
      setGuides({ x: null, y: snapped.guideY })
      const y = clamp01(now.start.captions.y + snapped.dy / H)
      edit((before) => ({ ...before, captions: { ...before.captions, y } }), now.tag)
      return
    }
    setGuides({ x: snapped.guideX, y: snapped.guideY })
    change(now, (item) => {
      const rest = keyframed(item.transform, item.keyframes, local(item))
      return setTransform(item, { x: rest.x + snapped.dx / W, y: rest.y + snapped.dy / H }, local(item))
    })
  }

  const up = () => {
    gesture.current = null
    setGuides({ x: null, y: null })
  }

  const open = (event: { clientX: number; clientY: number }) => {
    const at = toVideo(event)
    const box = boxes.findLast((one) => one.kind === 'text' && insideBox(one, at.x, at.y))
    if (!box) {
      const under = hitBox(boxes, at.x, at.y)
      if (under) openComponent(under.id)
      return
    }
    select(box.id)
    setTyping({ id: box.id, tag: `typing:${++strokes.current}` })
  }

  // Arrows move what is selected by one video pixel, ten with Shift. Left alone they step through frames.
  const press = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return
    const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[event.key]
    if (!way || event.altKey || event.metaKey || event.ctrlKey) return
    const box = boxes.find((one) => one.id === selectedId && one.kind !== 'clip')
    if (!box) return
    event.preventDefault()
    const step = (event.shiftKey ? 10 : 1) * (W / 1080)
    const [sx, sy] = [way[0] * step, way[1] * step]
    if (box.kind === 'captions') {
      edit((before) => ({ ...before, captions: { ...before.captions, y: clamp01(before.captions.y + sy / H) } }), 'nudge:captions')
      return
    }
    const at = playhead.get()
    const ids = selection.filter((id) => movingIn(doc).some((item) => item.id === id))
    const put = <T extends Moving>(item: T): T => {
      if (!ids.includes(item.id)) return item
      const rest = keyframed(item.transform, item.keyframes, at - item.startMs)
      return setTransform(item, { x: rest.x + sx / W, y: rest.y + sy / H }, at - item.startMs) ?? item
    }
    edit((before) => {
      const from = pinnedDoc(before, ids)
      return { ...from, overlays: from.overlays.map(put), texts: from.texts.map(put) }
    }, `nudge:${ids.join()}`)
  }

  const picked = boxes.filter((box) => selection.includes(box.id))
  const lead = picked.length === 1 && selection.length === 1 && (picked[0].kind === 'text' || picked[0].kind === 'overlay') ? picked[0] : null
  const shape = lead?.kind === 'overlay' && doc.overlays.some((item) => item.id === lead.id && item.media.kind === 'color')
  // The grips at the corners of a line would lie on top of those at its ends.
  const thin = shape && lead ? (lead.height < H * 0.08 ? 'low' : lead.width < W * 0.08 ? 'narrow' : null) : null
  const typed = typing ? doc.texts.find((item) => item.id === typing.id) : undefined
  const typedBox = typed && boxes.find((box) => box.id === typed.id)
  const place = (box: Box) => ({
    left: `${(box.cx / W) * 100}%`, top: `${(box.cy / H) * 100}%`, width: `${(box.width / W) * 100}%`, height: `${(box.height / H) * 100}%`,
    transform: `translate(-50%, -50%) rotate(${box.rotation}deg)`,
  })

  return (
    <>
      <div ref={layer} role="application" tabIndex={0} aria-label={t('area')} onKeyDown={press}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={open} onContextMenu={openMenu}
        className="absolute inset-0 touch-none rounded-lg [container-type:inline-size] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">
        {safe && zone && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg text-center text-[10px] font-medium text-white">
            <div className="absolute inset-x-0 top-0 flex items-end justify-center border-b border-dashed border-[#fff] bg-red-500/25 pb-1" style={{ height: `${zone.top * 100}%` }}>{t('safeTop')}</div>
            <div className="absolute inset-x-0 bottom-0 flex items-start justify-center border-t border-dashed border-[#fff] bg-red-500/25 pt-1" style={{ height: `${zone.bottom * 100}%` }}>{t('safeBottom')}</div>
            <div className="absolute border-x border-dashed border-[#fff]" style={{ top: `${zone.top * 100}%`, bottom: `${zone.bottom * 100}%`, left: `${zone.side * 100}%`, right: `${zone.side * 100}%` }} />
          </div>
        )}
        {guides.x !== null && <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-accent" style={{ left: `${(guides.x / W) * 100}%` }} />}
        {guides.y !== null && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 h-px bg-accent" style={{ top: `${(guides.y / H) * 100}%` }} />}
        {picked.map((box) => (
          <div key={box.id} data-box={box.kind} aria-hidden="true" className={cx('pointer-events-none absolute', box.kind === 'clip' ? 'rounded-lg ring-2 ring-accent ring-inset' : 'border-2 border-accent')} style={place(box)} />
        ))}
        {lead && !typing && (
          <div className="pointer-events-none absolute" style={place(lead)} onPointerDown={grab}>
            {!thin && CORNERS.map(([x, y]) => (
              <Handle key={`${x}${y}`} grip="scale" name={t('resize')} cursor={x === y ? 'cursor-nwse-resize' : 'cursor-nesw-resize'} style={{ left: `${x * 100}%`, top: `${y * 100}%` }}><span className="size-3 rounded-[3px] border-2 border-accent bg-[#fff]" /></Handle>
            ))}
            {lead.kind === 'text' && ([-1, 1] as const).map((side) => (
              <Handle key={side} grip={`width:${side}`} name={t('wider')} cursor="cursor-ew-resize" style={{ left: side < 0 ? '0%' : '100%', top: '50%' }}><span className="h-5 w-1.5 rounded-full border border-accent bg-[#fff]" /></Handle>
            ))}
            {shape && SIDES.map(([grip, x, y, name, cursor, bar]) => !(thin === 'low' && grip.startsWith('high')) && !(thin === 'narrow' && grip.startsWith('wide')) && (
              <Handle key={grip} grip={grip} name={t(name)} cursor={cursor} style={{ left: x, top: y }}><span className={cx('rounded-full border border-accent bg-[#fff]', bar)} /></Handle>
            ))}
            <Handle grip="rotate" name={t('rotate')} cursor="cursor-grab" style={{ left: '50%', top: 'calc(100% + 22px)' }}>
              <span className="size-3.5 rounded-full border-2 border-accent bg-[#fff]" />
            </Handle>
          </div>
        )}
        {typed && typedBox && (
          <textarea autoFocus aria-label={t('editText')} value={typed.text} maxLength={500}
            onPointerDown={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}
            onBlur={() => setTyping(null)}
            onKeyDown={(event) => { if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) { event.preventDefault(); event.stopPropagation(); setTyping(null); layer.current?.focus() } }}
            onChange={(event) => edit((before) => ({ ...before, texts: before.texts.map((one) => (one.id === typed.id ? { ...one, text: event.target.value } : one)) }), typing!.tag)}
            className="absolute resize-none overflow-hidden rounded-md border-2 border-accent bg-black/75 p-0 outline-none"
            style={{
              ...place(typedBox), minWidth: '40%', color: typed.style.color, fontFamily: cssFamily(typed.style.font), fontWeight: typed.style.weight,
              fontStyle: typed.style.italic ? 'italic' : 'normal', textTransform: typed.style.uppercase ? 'uppercase' : 'none', textAlign: typed.style.align,
              fontSize: `${(seenText(doc, typed).style.size * typedBox.scale * textUnit(W, H) * 100) / W}cqw`, lineHeight: typed.style.lineHeight,
            }} />
        )}
      </div>
      {menu && createPortal(
        <ContextMenu x={menu.x} y={menu.y} label={t('menu')} close={() => setMenu(null)} entries={[
          ...layerEntries(menu.id),
          ...(menu.id === CAPTIONS_ID ? [] : [{ label: t('duplicate'), keys: `${mod} D`, disabled: editor.locked, run: commands.duplicate }]),
          { label: t('delete'), keys: 'Delete', disabled: editor.locked, run: commands.remove },
        ]} />, menu.home)}
    </>
  )
}

const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]] as const
const SIDES = [
  ['wide:-1', '0%', '50%', 'wider', 'cursor-ew-resize', 'h-5 w-1.5'], ['wide:1', '100%', '50%', 'wider', 'cursor-ew-resize', 'h-5 w-1.5'],
  ['high:-1', '50%', '0%', 'higher', 'cursor-ns-resize', 'h-1.5 w-5'], ['high:1', '50%', '100%', 'higher', 'cursor-ns-resize', 'h-1.5 w-5'],
] as const

/** A grip with a hit area larger than it looks. */
function Handle({ grip, name, cursor, style, children }: {
  grip: string; name: string; cursor: string; style: { left: string; top: string }; children: ReactNode
}) {
  return (
    <span data-grip={grip} title={name} aria-hidden="true" style={style}
      className={cx('pointer-events-auto absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center', cursor)}>{children}</span>
  )
}
