'use client'

import { ArrowDownToLine, ArrowLeftToLine, ArrowRightToLine, Bookmark, BringToFront, ClipboardPaste, Copy, CopyPlus, Film as FilmIcon, FlipHorizontal2, FlipVertical2, Keyboard, Layers2, Magnet, Mic, Music, Plus, Redo2, Scissors, SendToBack, SquareSplitHorizontal, Trash2, Undo2, ZoomIn, ZoomOut } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from 'react'
import { componentOf } from '@/lib/video/engine/components'
import { canGroup, hasGroup } from '@/lib/video/engine/groups'
import { VIDEO_MAX_MS, type AudioItem } from '@/lib/video/doc'
import { canLower } from '@/lib/video/stack'
import { clampZoom, fitZoom, frameAtOrAfter, itemSpan, joints, nearestJoint, rulerStep, stackRows, ZOOM, zoomAt, type Joint } from '@/lib/video/engine/arrange'
import { CAPTIONS_ID, hasLayer } from '@/lib/video/engine/layers'
import { pictureOf } from '@/lib/video/nested'
import { MIN_ITEM_MS } from '@/lib/video/engine/edit'
import { clipSpans, docDurationMs } from '@/lib/video/timeline'
import { clock, cx, FOCUS, IconButton, type IconType } from './controls'
import { ComponentBar } from './component-bar'
import { DRAGGED_FILE } from './drop-zone'
import { useEditor } from './editor-context'
import { RecordDialog } from './record-dialog'
import { useModKey, useShortcuts } from './shortcuts'
import { useCanPaste, useCommands } from './timeline-commands'
import { Film, Ghost, Item, useGestures, Wave, type DragState, type Gestures, type MenuAt } from './timeline-items'
import { ContextMenu, ShortcutsDialog, useLayerEntries } from './timeline-menu'
import { Shelves } from './timeline-shelves'
import { usePlayhead, type Playhead } from './use-player'

const GAP = 3
const HEIGHT = { clips: 56, voice: 42, music: 38 }
const TONE = {
  voice: 'border border-(--tone-voice-line) bg-(--tone-voice) text-(--tone-voice-ink)',
  music: 'border border-(--tone-music-line) bg-(--tone-music) text-(--tone-music-ink)',
}

/** Items that overlap in time go on rows below each other. */
function stacked<T extends { startMs: number; durationMs: number }>(items: readonly T[], height: number) {
  const rows = stackRows(items)
  return {
    placed: items.map((item, i) => ({ item, top: rows[i] * (height + GAP) })),
    height: (Math.max(0, ...rows) + 1) * (height + GAP) - GAP,
  }
}

export function TimelineView() {
  const { doc, files, playhead, seek, pause, total, path, openComponent, closeComponent, selection, select, openPanel, panel, undo, redo, canUndo, canRedo, finishAt, locked, library, media } = useEditor()
  const t = useTranslations('video.kanvas')
  const tl = useTranslations('video.timeline')
  const all = useTranslations('video.komponen')
  const layers = useTranslations('video.lapis')
  const commands = useCommands()
  const canPaste = useCanPaste()
  const [zoom, setZoom] = useState<number | null>(null)
  const [room, setRoom] = useState(0)
  const [snapOn, setSnap] = useState(true)
  const [drag, setDrag] = useState<DragState | null>(null)
  const [menu, setMenu] = useState<MenuAt | null>(null)
  const [help, setHelp] = useState(false)
  const [recording, setRecording] = useState(false)
  // Not left open behind the next page: see VideoEditor.
  useLayoutEffect(() => () => { setHelp(false); setRecording(false) }, [])
  const mod = useModKey()
  const scroller = useRef<HTMLDivElement>(null)
  const origin = useRef<HTMLDivElement>(null)
  const shelf = useRef<HTMLDivElement>(null)
  const clipsRow = useRef<HTMLDivElement>(null)
  const scrollTo = useRef<number | null>(null)
  const emptyPress = useRef(false)

  const label = room && room < 560 ? 40 : 122
  const pps = zoom ?? 60
  const px = pps / 1000
  const length = docDurationMs(doc)
  const width = Math.max(room - label, (Math.min(VIDEO_MAX_MS, length) + 4000) * px + 64)

  // The first time the track has a width, the whole video is made to fit in it.
  const firstFit = useRef({ length, hasClips: doc.clips.length > 0 })
  useLayoutEffect(() => { firstFit.current = { length, hasClips: doc.clips.length > 0 } })
  useEffect(() => {
    const view = scroller.current
    if (!view) return
    const watch = new ResizeObserver(() => {
      const wide = view.clientWidth
      setRoom(wide)
      if (wide > 100 && firstFit.current.hasClips) setZoom((now) => now ?? fitZoom(firstFit.current.length, wide - (wide < 560 ? 40 : 122)))
    })
    watch.observe(view)
    return () => watch.disconnect()
  }, [])

  // When the playhead leaves the view, by playing or by a key, the view turns a page.
  useEffect(() => playhead.subscribe(() => {
    const view = scroller.current
    if (!view) return
    const x = playhead.get() * px
    const seen = view.clientWidth - label
    if (x < view.scrollLeft || x > view.scrollLeft + seen - 40) view.scrollLeft = Math.max(0, x - 60)
  }), [playhead, px, label])

  /** Zooms so that the moment under `anchor` (px from the start of the visible track) stays put. */
  const zoomTo = (next: number, anchor?: number) => {
    const view = scroller.current
    if (!view) return
    const value = clampZoom(next)
    const head = playhead.get() * px - view.scrollLeft
    const at = anchor ?? (head >= 0 && head <= view.clientWidth - label ? head : (view.clientWidth - label) / 2)
    scrollTo.current = zoomAt(pps, value, view.scrollLeft, at)
    setZoom(value)
  }
  useLayoutEffect(() => {
    if (scrollTo.current !== null && scroller.current) scroller.current.scrollLeft = scrollTo.current
    scrollTo.current = null
  }, [zoom])
  const fit = () => { scrollTo.current = 0; if (scroller.current) scroller.current.scrollLeft = 0; setZoom(fitZoom(length, room - label)) }

  const wheel = useRef<(event: WheelEvent) => void>(() => undefined)
  useEffect(() => {
    wheel.current = (event) => {
      // Ctrl or ⌘ with the wheel, and a pinch on a trackpad, zoom at the pointer.
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      zoomTo(pps * Math.exp(-event.deltaY * 0.004), event.clientX - scroller.current!.getBoundingClientRect().left - label)
    }
  })
  useEffect(() => {
    const view = scroller.current
    if (!view) return
    const turn = (event: WheelEvent) => wheel.current(event)
    view.addEventListener('wheel', turn, { passive: false })
    return () => view.removeEventListener('wheel', turn)
  }, [])

  useShortcuts({
    k: commands.split, s: commands.split, 'mod+b': commands.split, 'mod+shift+b': commands.splitAll, m: commands.marker, 'shift+Delete': commands.remove, q: () => commands.trim('before'), w: () => commands.trim('after'), 'mod+d': commands.duplicate, 'mod+c': commands.copy, 'mod+x': commands.cut, 'mod+v': commands.paste,
    Delete: commands.remove, Backspace: commands.remove, 'alt+ArrowLeft': () => commands.nudge(-1), 'alt+ArrowRight': () => commands.nudge(1), 'alt+ArrowUp': () => commands.lift(), 'alt+ArrowDown': () => commands.lower(),
    'mod+a': commands.selectAll, 'mod+g': commands.group, 'mod+shift+g': commands.ungroup, 'alt+g': commands.combine, 'alt+shift+g': () => commands.takeApart(), Escape: () => { if (selection.length) select(null); else if (path.length) closeComponent() }, t: commands.newText, n: () => setSnap((on) => !on),
    '[': () => commands.selectSide('left'), ']': () => commands.selectSide('right'), 'alt+]': () => commands.order('forward'), 'alt+[': () => commands.order('backward'), 'mod+]': () => commands.order('front'), 'mod+[': () => commands.order('back'),
    'mod+=': () => zoomTo(pps * 1.4), 'mod+-': () => zoomTo(pps / 1.4), 'shift+z': fit, 'shift+1': fit, '?': () => setHelp(true),
  }, finishAt === null && !menu && !help && !recording)

  const gestures = useGestures({ px, snapOn, label, setDrag, openMenu: setMenu, origin, scroller, rows: shelf, clips: clipsRow, commands })
  /** A file of the Media panel lands where it is dropped: above the clips it lies on top of the video, sound becomes music. */
  const dragOver = (event: DragEvent) => { if (!locked && event.dataTransfer.types.includes(DRAGGED_FILE)) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }
  const drop = (event: DragEvent) => {
    const file = library.find(event.dataTransfer.getData(DRAGGED_FILE))
    if (!file || locked) return
    event.preventDefault()
    const atMs = timeAt(event.clientX)
    if (file.kind === 'audio') return media.addAudio(file, 'music', atMs)
    if (event.clientY < clipsRow.current!.getBoundingClientRect().top) media.addOverlay(file, atMs)
    else media.addClip(file, atMs)
  }
  const timeAt = (clientX: number) => Math.max(0, Math.min(length, (clientX - origin.current!.getBoundingClientRect().left) / px))

  /** Drags the playhead along the ruler. */
  const scrub = (event: ReactPointerEvent) => {
    if (event.button !== 0) return
    event.stopPropagation()
    pause()
    seek(timeAt(event.clientX))
    const move = (next: PointerEvent) => seek(timeAt(next.clientX))
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  const voices = stacked(doc.audio.filter((item) => item.role === 'voice'), HEIGHT.voice)
  const music = stacked(doc.audio.filter((item) => item.role !== 'voice'), HEIGHT.music)
  const place = (startMs: number, durationMs: number) => ({ left: startMs * px, width: Math.max(6, durationMs * px - 1) })

  const sound = (tone: 'voice' | 'music', { item, top }: { item: AudioItem; top: number }) => {
    const height = HEIGHT[tone]
    const name = item.voice?.text || tl(item.role)
    return (
      <Item key={item.id} id={item.id} name={`${tl(item.role)} ${item.voice?.text ?? ''}`.trim()} startMs={item.startMs} lengthMs={item.durationMs} {...place(item.startMs, item.durationMs)} top={top} height={height} look={TONE[tone]} gestures={gestures}>
        <span className="block truncate px-2.5 pb-3 leading-4">{name}</span>
        <Wave item={item} file={files[item.assetId]} className="h-2.5" />
      </Item>
    )
  }

  const layerEntries = useLayerEntries()
  const items = selection.some((id) => id !== CAPTIONS_ID)
  const lifted = selection.length === 1 && doc.overlays.some((item) => item.id === selection[0] && canLower(item))
  const chosen = menu ? itemSpan(doc, menu.id) : null
  const cuts = (atMs: number) => !!chosen && atMs - chosen.startMs >= MIN_ITEM_MS && chosen.endMs - atMs >= MIN_ITEM_MS

  return (
    <section aria-label={tl('label')} className="@container flex min-h-0 flex-col bg-white select-none lg:overflow-hidden lg:rounded-lg">
      <ComponentBar />
      <div role="toolbar" aria-label={t('toolbar')} className="flex h-11 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-hairline px-2">
        <div className="flex items-center gap-0.5">
          <IconButton icon={Undo2} label={t('undo')} keys={`${mod}+Z`} disabled={!canUndo || locked} onClick={undo} />
          <IconButton icon={Redo2} label={t('redo')} keys={`${mod}+Y`} disabled={!canRedo || locked} onClick={redo} />
          <Divider />
          <IconButton icon={SquareSplitHorizontal} label={t('split')} keys="K" disabled={locked || !doc.clips.length} onClick={commands.split} />
          <IconButton icon={ArrowLeftToLine} label={t('trimBefore')} keys="Q" disabled={locked || !doc.clips.length} onClick={() => commands.trim('before')} />
          <IconButton icon={ArrowRightToLine} label={t('trimAfter')} keys="W" disabled={locked || !doc.clips.length} onClick={() => commands.trim('after')} />
          <IconButton icon={Trash2} label={t('delete')} keys="Delete" disabled={locked || !selection.length} onClick={commands.remove} />
          <Divider />
          <IconButton icon={Copy} label={t('copy')} keys={`${mod}+C`} disabled={!items} onClick={commands.copy} />
          <IconButton icon={Scissors} label={t('cutItems')} keys={`${mod}+X`} disabled={locked || !items} onClick={commands.cut} />
          <IconButton icon={ClipboardPaste} label={t('paste')} keys={`${mod}+V`} disabled={locked || !canPaste} onClick={commands.paste} />
          <IconButton icon={CopyPlus} label={t('duplicate')} keys={`${mod}+D`} disabled={locked || !items} onClick={commands.duplicate} />
          <Divider />
          {lifted
            ? <IconButton icon={ArrowDownToLine} label={layers('lower')} keys="Alt+↓" disabled={locked} onClick={() => commands.lower()} />
            : <IconButton icon={Layers2} label={layers('lift')} keys="Alt+↑" disabled={locked || selection.length !== 1 || !doc.clips.some((clip) => clip.id === selection[0])} onClick={() => commands.lift()} />}
          <IconButton icon={BringToFront} label={layers('forward')} keys="Alt+]" disabled={locked || !hasLayer(doc, selection)} onClick={() => commands.order('forward')} />
          <IconButton icon={SendToBack} label={layers('backward')} keys="Alt+[" disabled={locked || !hasLayer(doc, selection)} onClick={() => commands.order('backward')} />
          <Divider />
          <IconButton icon={Bookmark} label={t('marker')} keys="M" disabled={locked || !doc.clips.length} onClick={commands.marker} />
          <IconButton icon={FlipVertical2} label={t('mirror')} disabled={locked || !doc.clips.length} onClick={() => commands.flip('flipX')} />
          <IconButton icon={FlipHorizontal2} label={t('upsideDown')} disabled={locked || !doc.clips.length} onClick={() => commands.flip('flipY')} />
          {selection.length > 1 && <span role="status" className="ml-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-accent-deep">{t('selected', { count: selection.length })}</span>}
        </div>
        <div className="flex items-center gap-0.5">
          <IconButton icon={Mic} label={t('record')} disabled={locked || !doc.clips.length || path.length > 0} onClick={() => setRecording(true)} />
          <IconButton icon={Magnet} label={t('snap')} keys="N" active={snapOn} onClick={() => setSnap(!snapOn)} />
          <Divider />
          <IconButton icon={ZoomOut} label={tl('zoomOut')} keys={`${mod} -`} disabled={pps <= ZOOM.min} onClick={() => zoomTo(pps / 1.4)} />
          <input type="range" aria-label={t('zoom')} min={Math.log(ZOOM.min)} max={Math.log(ZOOM.max)} step={0.01} value={Math.log(pps)} onChange={(event) => zoomTo(Math.exp(Number(event.target.value)))} className={cx('w-20 accent-accent @max-[52rem]:hidden', FOCUS)} />
          <IconButton icon={ZoomIn} label={tl('zoomIn')} keys={`${mod} +`} disabled={pps >= ZOOM.max} onClick={() => zoomTo(pps * 1.4)} />
          <button type="button" title={t('fitAll')} data-keys="Shift+Z" onClick={fit} className={cx('h-9 rounded-lg px-2 text-[13px] font-medium text-ink hover:bg-zinc-100', FOCUS)}>{t('fit')}</button>
          <IconButton icon={Keyboard} label={t('shortcuts')} keys="?" onClick={() => setHelp(true)} className="@max-[44rem]:hidden" />
        </div>
      </div>

      <div ref={scroller} onDragOver={dragOver} onDrop={drop} className="relative min-h-0 flex-1 overflow-auto overscroll-contain">
        <div className="relative min-h-full pb-3" style={{ width: label + width }}
          onPointerDownCapture={() => { emptyPress.current = false }}
          onPointerDown={() => { emptyPress.current = true }}
          onClick={(event) => {
            if (!emptyPress.current || event.clientX < scroller.current!.getBoundingClientRect().left + label) return
            select(null)
            seek(timeAt(event.clientX))
          }}>
          <Ruler markers={doc.markers ?? []} pps={pps} width={width} label={label} total={total} playhead={playhead} name={tl('ruler')} seek={seek} scrub={scrub} />
          <div ref={origin} aria-hidden="true" className="absolute top-0" style={{ left: label }} />

          <div className="space-y-1.5 pt-2">
            <Shelves ref={shelf} px={px} label={label} drag={drag} gestures={gestures} />
            <Row ref={clipsRow} icon={FilmIcon} name={tl('clips')} label={label} height={HEIGHT.clips}>
              <Clips px={px} gestures={gestures} drag={drag} panelOpen={panel === 'transitions'} />
            </Row>
            <Row icon={Mic} name={tl('voice')} label={label} height={voices.height}>
              {voices.placed.map((placed) => sound('voice', placed))}
              {!voices.placed.length && <Ghost onClick={() => openPanel('voice')}>{t('writeVoice')}</Ghost>}
            </Row>
            <Row icon={Music} name={tl('music')} label={label} height={music.height}>
              {music.placed.map((placed) => sound('music', placed))}
              {!music.placed.length && <Ghost onClick={() => openPanel('music')}>{t('addMusic')}</Ghost>}
            </Row>
          </div>

          {doc.markers?.map((ms) => <span key={ms} aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-[17] w-px bg-amber-500/50" style={{ left: label + ms * px }} />)}
          <Needle playhead={playhead} px={px} label={label} />
          {drag?.tip
            ? <Marker x={label + drag.tip.ms * px} text={drag.tip.text} />
            : drag?.guide != null && <Marker x={label + drag.guide * px} text={clock(drag.guide, true)} />}
        </div>
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} label={t('menu')} close={() => setMenu(null)} entries={[
          ...(menu.id === CAPTIONS_ID ? [] : [
            { label: t('split'), keys: 'K', disabled: locked || !cuts(playhead.get()), run: commands.split },
            { label: t('trimBefore'), keys: 'Q', disabled: locked || !cuts(playhead.get()), run: () => commands.trim('before') },
            { label: t('trimAfter'), keys: 'W', disabled: locked || !cuts(playhead.get()), run: () => commands.trim('after') },
            { label: t('copy'), keys: `${mod} C`, run: commands.copy },
            { label: t('cutItems'), keys: `${mod} X`, disabled: locked, run: commands.cut },
            { label: t('paste'), keys: `${mod} V`, disabled: locked || !canPaste, run: commands.paste },
            { label: t('duplicate'), keys: `${mod} D`, disabled: locked, run: commands.duplicate },
            ...(canGroup(doc, selection) ? [{ label: t('group'), keys: `${mod} G`, disabled: locked, run: commands.group }] : []),
            ...(hasGroup(doc, [menu.id]) ? [{ label: t('ungroup'), keys: `${mod} Shift G`, disabled: locked, run: commands.ungroup }] : []),
            { label: all('combine'), keys: 'Alt G', disabled: locked, run: commands.combine },
            ...(componentOf(doc, menu.id) ? [
              { label: all('open'), keys: '', run: () => openComponent(menu.id) },
              { label: all('apart'), keys: 'Alt Shift G', disabled: locked, run: () => commands.takeApart(menu.id) },
              { label: all('keep'), keys: '', disabled: locked, run: () => void commands.keep(menu.id) },
            ] : []),
            ...(doc.clips.some((clip) => clip.id === menu.id) ? [
              { label: t('mirror'), keys: '', disabled: locked, run: () => commands.flip('flipX') },
              { label: t('upsideDown'), keys: '', disabled: locked, run: () => commands.flip('flipY') },
            ] : []),
          ]),
          ...layerEntries(menu.id),
          { label: t('delete'), keys: 'Delete', disabled: locked, run: commands.remove },
          { label: t('undo'), keys: `${mod} Z`, disabled: locked, run: undo },
        ]} />
      )}
      {help && <ShortcutsDialog close={() => setHelp(false)} />}
      {recording && <RecordDialog close={() => setRecording(false)} />}
    </section>
  )
}

const Divider = () => <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-hairline" />

function Row({ ref, icon: Icon, name, label, height, children }: { ref?: Ref<HTMLDivElement>; icon: IconType; name: string; label: number; height: number; children: ReactNode }) {
  return (
    <div ref={ref} role="group" aria-label={name} className="flex">
      <div title={name} style={{ width: label }} className={cx('sticky left-0 z-20 flex shrink-0 items-center gap-1.5 border-r border-hairline bg-white text-xs font-medium text-ink-muted before:absolute before:inset-x-0 before:-top-2 before:h-2 before:bg-white', label > 40 ? 'pl-3' : 'justify-center')}>
        <Icon size={14} aria-hidden="true" />{label > 40 && <span className="truncate">{name}</span>}
      </div>
      <div className="relative flex-1" style={{ height }}>{children}</div>
    </div>
  )
}

/** The main track: clips drawn up to the middle of each transition, a dot on every joint. */
function Clips({ px, gestures, drag, panelOpen }: { px: number; gestures: Gestures; drag: DragState | null; panelOpen: boolean }) {
  const { doc, files, openPanel, openComponent } = useEditor()
  const t = useTranslations('video.kanvas')
  const tl = useTranslations('video.timeline')
  const spans = clipSpans(doc)
  const seam = (i: number) => (i <= 0 ? 0 : i >= spans.length ? spans[spans.length - 1].endMs : spans[i].startMs + spans[i].transitionMs / 2)
  if (!spans.length) return <Ghost onClick={() => openPanel('media')}>{t('firstClip')}</Ghost>
  const carried = drag?.reorder
  const others = spans.filter((span) => span.clip.id !== carried?.id)
  const dropMs = carried ? (carried.index >= others.length ? spans[spans.length - 1].endMs : seam(others[carried.index].index)) : 0
  const carriedIndex = spans.findIndex((span) => span.clip.id === carried?.id)
  // What comes down from a layer has no place among the clips yet, only its length.
  const own = carried && carriedIndex < 0 ? itemSpan(doc, carried.id) : null
  const carriedWidth = own ? (own.endMs - own.startMs) * px : carried ? (seam(carriedIndex + 1) - seam(carriedIndex)) * px : 0
  return (
    <>
      {spans.map(({ clip, index, startMs }) => {
        const left = seam(index) * px
        const width = Math.max(6, (seam(index + 1) - seam(index)) * px - 2)
        const file = files[pictureOf(clip.media)?.assetId ?? '']
        const name = clip.media.kind === 'group' ? clip.media.name : t('clipName', { number: index + 1 })
        return (
          <Item key={clip.id} id={clip.id} name={name} startMs={startMs} lengthMs={clip.durationMs} left={left + 1} width={width} top={0} height={HEIGHT.clips}
            look="bg-(--tone-clip)" faded={carried?.id === clip.id || drag?.lane?.id === clip.id} open={clip.media.kind === 'group' ? () => openComponent(clip.id) : undefined} gestures={gestures}>
            <Film media={clip.media} file={file} width={width} height={HEIGHT.clips} msPerPx={1 / px} />
            <span className="absolute inset-x-0 top-0 truncate bg-(--tone-clip) px-3 leading-4 text-white">{name}</span>
          </Item>
        )
      })}
      {!carried && joints(doc).map((joint) => <JointDot key={joint.clipId} joint={joint} left={seam(joint.index) * px} panelOpen={panelOpen} />)}
      {carried && (
        <>
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-20 rounded-md border-2 border-accent bg-accent/25 shadow-lg" style={{ left: carried.x - carriedWidth / 2, width: carriedWidth }} />
          <span aria-hidden="true" className="pointer-events-none absolute -inset-y-1 z-20 w-[3px] -translate-x-1/2 rounded-full bg-accent" style={{ left: Math.max(2, dropMs * px) }} />
        </>
      )}
      <button type="button" aria-label={t('addClipEnd')} title={t('addClipEnd')} onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); openPanel('media') }}
        className={cx('absolute inset-y-0 flex w-10 items-center justify-center rounded-md border border-dashed border-zinc-400 bg-white text-ink-muted hover:border-accent hover:text-accent-deep', FOCUS)}
        style={{ left: spans[spans.length - 1].endMs * px + 8 }}><Plus size={18} aria-hidden="true" />
        <span className="sr-only">{tl('clips')}</span>
      </button>
    </>
  )
}

function JointDot({ joint, left, panelOpen }: { joint: Joint; left: number; panelOpen: boolean }) {
  const { doc, playhead, seek, pause, openPanel, select } = useEditor()
  const t = useTranslations('video.kanvas')
  // The open transitions panel works on the joint nearest to the playhead.
  const here = nearestJoint(doc, usePlayhead(playhead))?.clipId === joint.clipId
  const on = panelOpen && here
  const set = joint.kind !== 'none'
  return (
    <button type="button" aria-pressed={on} aria-label={t(set ? 'jointSet' : 'jointNone', { number: joint.index + 1 })} title={t(set ? 'jointChange' : 'jointAdd')}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => { event.stopPropagation(); pause(); select(joint.clipId); seek(frameAtOrAfter(joint.atMs)); openPanel('transitions') }}
      className={cx('absolute top-1/2 z-[15] flex size-[22px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md border shadow-[0_1px_3px_rgb(23_24_39/0.35)] before:absolute before:-inset-[5px]', on ? 'border-accent bg-accent text-white' : 'border-white bg-white text-ink hover:text-accent-deep', FOCUS)}
      style={{ left }}>
      {set ? <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1.5 6 6 1 10.5ZM11 1.5 6 6l5 4.5Z" fill="currentColor" /></svg> : <Plus size={13} aria-hidden="true" />}
    </button>
  )
}

function Ruler({ markers, pps, width, label, total, playhead, name, seek, scrub }: {
  markers: readonly number[]; pps: number; width: number; label: number; total: number; playhead: Playhead; name: string; seek: (ms: number) => void; scrub: (event: ReactPointerEvent) => void
}) {
  const ms = usePlayhead(playhead)
  const step = rulerStep(pps)
  const keys = (event: KeyboardEvent) => {
    const to = { ArrowLeft: ms - 1000, ArrowRight: ms + 1000, Home: 0, End: total }[event.key]
    if (to === undefined) return
    event.preventDefault()
    seek(Math.max(0, Math.min(total, to)))
  }
  return (
    <div className="sticky top-0 z-30 flex h-6 bg-white">
      <div className="sticky left-0 z-10 shrink-0 border-r border-hairline bg-white" style={{ width: label }} />
      <div role="slider" tabIndex={0} aria-label={name} aria-valuemin={0} aria-valuemax={Math.round(total / 1000)} aria-valuenow={Math.round(ms / 1000)} aria-valuetext={clock(ms, true)}
        onKeyDown={keys} onPointerDown={scrub} onClick={(event) => event.stopPropagation()}
        className={cx('relative flex-1 cursor-pointer touch-none border-b border-hairline text-[10px] text-ink-muted tabular-nums', FOCUS)}>
        {Array.from({ length: Math.floor(width / (step * pps)) + 1 }, (_, i) => i * step).filter((second) => second * 1000 <= VIDEO_MAX_MS).map((second) => (
          <span key={second} className="absolute inset-y-0 border-l border-zinc-300 pl-1 leading-6" style={{ left: second * pps }}>{clock(second * 1000, step < 1)}</span>
        ))}
        {markers.map((at) => <Bookmark key={at} size={12} aria-hidden="true" className="absolute top-2 -translate-x-1/2 fill-amber-500 text-amber-500" style={{ left: (at * pps) / 1000 }} />)}
        <span aria-hidden="true" className="absolute top-0 block h-6 w-4 -translate-x-1/2 cursor-ew-resize" style={{ left: (ms * pps) / 1000 }}>
          <svg width="16" height="24" viewBox="0 0 16 24"><path d="M2 5a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v9l-6 7-6-7Z" fill="var(--color-ink)" /></svg>
        </span>
      </div>
    </div>
  )
}

function Needle({ playhead, px, label }: { playhead: Playhead; px: number; label: number }) {
  return <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-[18] -ml-px w-0.5 bg-ink" style={{ left: label, transform: `translateX(${usePlayhead(playhead) * px}px)` }} />
}

/** A line at a time, named: what an edge sticks to, or where a trimmed edge is now. */
function Marker({ x, text }: { x: number; text: string }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 z-[19] w-0.5 -translate-x-1/2 bg-accent" style={{ left: x }}>
      <span className="sticky top-7 ml-1.5 inline-block rounded bg-accent px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap text-white tabular-nums">{text}</span>
    </div>
  )
}
