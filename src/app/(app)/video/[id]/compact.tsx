'use client'

import { ArrowDown, ArrowDownToLine, ArrowLeft, ArrowLeftToLine, ArrowRightToLine, ArrowUp, ChevronLeft, ChevronRight, ClipboardPaste, Component as ComponentIcon, Copy, FolderOpen, Layers2, Plus, Scissors, SquareSplitHorizontal, Trash2, Ungroup } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { frameAtOrAfter, joints, nearestJoint, showClipAt, type Joint } from '@/lib/video/engine/arrange'
import { CAPTIONS_ID } from '@/lib/video/engine/boxes'
import { clipSpans } from '@/lib/video/engine'
import { componentOf } from '@/lib/video/engine/components'
import { hasLayer } from '@/lib/video/engine/layers'
import { DOC_LIMITS } from '@/lib/video/validate'
import { ClipPicture } from './clip-picture'
import { ComponentBar } from './component-bar'
import { clock, cx, FIELD, FOCUS, SECONDARY, type IconType } from './controls'
import { canLower } from '@/lib/video/stack'
import { useEditor, type PanelId } from './editor-context'
import { ThemeButton } from './header'
import { Inspector } from './inspector'
import { PanelBodies } from './left-panel'
import { useMediaName } from './media-name'
import { Preview } from './preview'
import { useClipAtPlayhead } from './tiles'
import { useCanPaste, useCommands } from './timeline-commands'
import { PANEL_ICONS } from './tool-rail'
import { usePlayhead } from './use-player'

/** The filters' own panel stays on the laptop; the rest does the whole job on a phone. */
const TABS: readonly PanelId[] = ['media', 'voice', 'text', 'shapes', 'components', 'captions', 'effects', 'transitions', 'filters', 'music', 'sfx', 'cover']

const watchKeyboard = (changed: () => void) => {
  window.visualViewport?.addEventListener('resize', changed)
  return () => window.visualViewport?.removeEventListener('resize', changed)
}
/** How much of the screen a phone's keyboard covers. Pinch zoom also makes the visual viewport smaller, `scale` takes that out. */
const keyboardHeight = () => {
  const view = window.visualViewport
  const covered = view ? Math.round(window.innerHeight - view.height * view.scale) : 0
  return covered > 120 ? covered : 0
}

/**
 * The editor below 1024 px (SPEK-UI 13): the picture, a strip of clips, and one tool at a time under it, or beside it on
 * a tablet. What is selected takes the place of the tool. Panels made for the laptop get finger-sized fields here.
 */
export function Compact() {
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.compact')
  const { panel, openPanel, selectedId, select, locked, doc, total, replacing } = useEditor()
  const keyboard = useSyncExternalStore(watchKeyboard, keyboardHeight, () => 0)
  const body = useRef<HTMLDivElement>(null)

  // A panel opened from the settings of an item (its filter) comes in front of them, until something else is picked.
  const [seen, setSeen] = useState({ panel, selectedId })
  const [item, setItem] = useState(selectedId !== null)
  if (seen.panel !== panel || seen.selectedId !== selectedId) {
    setSeen({ panel, selectedId })
    setItem(selectedId !== null && seen.panel === panel)
  }
  useEffect(() => { body.current?.scrollTo(0, 0) }, [item, selectedId, panel])
  const tabs = TABS.includes(panel) ? TABS : [...TABS, panel]

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row" style={{ paddingBottom: keyboard }}>
      <div className={cx('flex min-h-0 shrink-0 flex-col md:h-auto md:min-w-0 md:flex-1', keyboard ? 'h-[45%]' : 'h-[55%]')}>
        <div className="min-h-0 flex-1 [&>section]:h-full"><Preview /></div>
        <ComponentBar />
        {total > 0 && <Scrubber />}
        {!keyboard && doc.clips.length > 0 && <ClipStrip />}
      </div>
      <div className="flex min-h-0 flex-1 flex-col border-t border-hairline bg-white md:max-w-[380px] md:border-t-0 md:border-l">
        <nav aria-label={t('editor.tools')} className="flex shrink-0 overflow-x-auto border-b border-hairline">
          {tabs.map((id) => {
            const Icon = PANEL_ICONS[id]
            const on = panel === id && !item
            return (
              <button key={id} type="button" aria-pressed={on} disabled={locked} onClick={() => { select(null); setItem(false); openPanel(id) }}
                className={cx('flex h-13 min-w-12 flex-[1_0_auto] flex-col items-center justify-center gap-0.5 border-b-2 px-1 text-[11px] font-medium disabled:opacity-40', on ? 'border-accent text-accent-deep' : 'border-transparent text-ink-muted', FOCUS, 'focus-visible:-outline-offset-2')}>
                <Icon size={20} aria-hidden="true" />{t(`panels.${id}`)}
              </button>
            )
          })}
        </nav>
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pt-3 [&_button]:min-h-11 [&_input:not([type=range],[type=radio],[type=color])]:min-h-11 [&_input:not([type=range],[type=radio],[type=color])]:text-base [&_input[type=range]]:h-11 [&_select]:h-11 [&_select]:text-base [&_textarea]:text-base">
          {item && (
            <div inert={locked} className={cx('-mt-3', locked && 'opacity-50')}>
              <button type="button" onClick={() => { select(null); setItem(false) }} className={cx('flex items-center gap-1.5 px-4 text-sm font-semibold text-accent-deep', FOCUS)}><ArrowLeft size={16} aria-hidden="true" />{h('back')}</button>
              {/* The pictures to choose from would start below the edge of a phone. */}
              {replacing !== selectedId && <ItemTools />}
              <Inspector />
            </div>
          )}
          <div hidden={item}>
            {total === 0 && <Empty />}
            {!locked && <PasteTool />}
            {!locked && <Placed />}
            <PanelBodies />
          </div>
          <p className="px-4 pt-2 pb-6 text-center text-xs text-ink-muted">{h('laptop')}</p>
          <div className="flex justify-center pb-4 sm:hidden"><ThemeButton /></div>
        </div>
      </div>
    </div>
  )
}

function Scrubber() {
  const { playhead, seek, pause, total } = useEditor()
  const t = useTranslations('video.kanvas')
  const ms = usePlayhead(playhead)
  return <input type="range" aria-label={t('position')} aria-valuetext={clock(ms, true)} min={0} max={total} step={1} value={Math.round(ms)} onChange={(event) => { pause(); seek(Number(event.target.value)) }} className={cx('mx-4 h-11 shrink-0 accent-accent', FOCUS)} />
}

/** The clips in a row: tap one to see it and to change it. */
function ClipStrip() {
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.compact')
  const { doc, panel, selectedId, select, seek, pause, playhead, openPanel, locked } = useEditor()
  const seams = panel === 'transitions' ? joints(doc) : []
  const under = useClipAtPlayhead()
  const row = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const [strip, clip] = [row.current, row.current?.querySelector<HTMLElement>('[data-under]')]
    // Not scrollIntoView: that would move the page as well.
    if (strip && clip) strip.scrollTo({ left: clip.offsetLeft - (strip.clientWidth - clip.offsetWidth) / 2 })
  }, [under])
  return (
    <ul ref={row} aria-label={h('clips')} className="relative flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-3">
      {clipSpans(doc).map(({ clip, startMs, endMs }, index) => (
        <Fragment key={clip.id}>
          {index > 0 && seams[index - 1] && <li><JointButton joint={seams[index - 1]} /></li>}
          <li data-under={clip.id === under || undefined}>
            <button type="button" aria-pressed={clip.id === selectedId} aria-label={h('clip', { number: index + 1, from: clock(startMs), to: clock(endMs) })}
              onClick={() => {
                const at = showClipAt(doc, clip.id, playhead.get())
                if (at !== null) { pause(); seek(at) }
                select(clip.id)
              }}
              className={cx('relative block h-14 w-11 overflow-hidden rounded-lg border-2 bg-zinc-200', clip.id === selectedId ? 'border-accent' : clip.id === under ? 'border-ink' : 'border-transparent', FOCUS)}>
              <ClipPicture clipId={clip.id} />
              <span aria-hidden="true" className="absolute right-0.5 bottom-0.5 rounded bg-black/75 px-1 text-[10px] font-medium text-white tabular-nums">{index + 1}</span>
            </button>
          </li>
        </Fragment>
      ))}
      <li><button type="button" disabled={locked} aria-label={t('kanvas.addClipEnd')} title={t('kanvas.addClipEnd')} onClick={() => { select(null); seek(Number.MAX_SAFE_INTEGER); openPanel('media') }} className={cx('flex h-14 w-11 items-center justify-center rounded-lg border border-dashed border-zinc-400 text-ink-muted disabled:opacity-40', FOCUS)}><Plus size={18} aria-hidden="true" /></button></li>
    </ul>
  )
}

/** Between two clips while Transisi is open: tap one to choose how those two change over. */
function JointButton({ joint }: { joint: Joint }) {
  const t = useTranslations('video.kanvas')
  const { doc, playhead, seek, pause, select, locked } = useEditor()
  // The panel works on the joint nearest to the playhead.
  const on = useSyncExternalStore(playhead.subscribe, () => nearestJoint(doc, playhead.get())?.clipId === joint.clipId, () => false)
  const set = joint.kind !== 'none'
  const Icon = set ? PANEL_ICONS.transitions : Plus
  return (
    <button type="button" disabled={locked} aria-pressed={on} aria-label={t(set ? 'jointSet' : 'jointNone', { number: joint.index + 1 })}
      onClick={() => {
        pause(); select(null); seek(frameAtOrAfter(joint.atMs))
        // Its choices are under the packs, below the edge of a phone.
        document.getElementById('video-joint')?.scrollIntoView({ block: 'start' })
      }}
      className={cx('flex h-14 w-9 items-center justify-center rounded-lg border disabled:opacity-40', on ? 'border-accent bg-accent text-white' : 'border-hairline bg-white', !on && (set ? 'text-accent-deep' : 'text-ink-muted'), FOCUS)}>
      <Icon size={16} aria-hidden="true" />
    </button>
  )
}

/** What the timeline does on a laptop: cut at the playhead, change places, delete. */
function ItemTools() {
  const h = useTranslations('video.halaman.compact')
  const { doc, selection, selectedId, actions, openComponent } = useEditor()
  const c = useTranslations('video.komponen')
  const l = useTranslations('video.lapis')
  const commands = useCommands()
  const canPaste = useCanPaste()
  if (!selectedId || selectedId === CAPTIONS_ID) return null
  const at = doc.clips.findIndex((clip) => clip.id === selectedId)
  const tools: [string, IconType, () => void, boolean?][] = [
    [h('split'), SquareSplitHorizontal, commands.split],
    [h('cutBefore'), ArrowLeftToLine, () => commands.trim('before')],
    [h('cutAfter'), ArrowRightToLine, () => commands.trim('after')],
    ...(at >= 0 ? [[h('earlier'), ChevronLeft, () => actions.move(-1), at === 0], [h('later'), ChevronRight, () => actions.move(1), at === doc.clips.length - 1]] as typeof tools : []),
    ...(componentOf(doc, selectedId) ? [[c('open'), FolderOpen, () => openComponent(selectedId)], [c('apart'), Ungroup, () => commands.takeApart(selectedId)]] as typeof tools : []),
    ...(selection.length > 1 || !componentOf(doc, selectedId) ? [[c('combineShort'), ComponentIcon, commands.combine]] as typeof tools : []),
    ...(at >= 0 && selection.length === 1 && doc.clips.length > 1 ? [[l('liftShort'), Layers2, () => commands.lift()]] as typeof tools : []),
    ...(selection.length === 1 && doc.overlays.some((item) => item.id === selectedId && canLower(item)) ? [[l('lowerShort'), ArrowDownToLine, () => commands.lower()]] as typeof tools : []),
    ...(hasLayer(doc, selection) ? [[l('up'), ArrowUp, () => commands.order('forward')], [l('down'), ArrowDown, () => commands.order('backward')]] as typeof tools : []),
    [h('copy'), Copy, commands.copy],
    [h('cut'), Scissors, commands.cut],
    ...(canPaste ? [[h('paste'), ClipboardPaste, commands.paste]] as typeof tools : []),
    [h('remove'), Trash2, commands.remove],
  ]
  return (
    <div className="space-y-2 border-b border-hairline px-4 pb-3">
      <div role="group" aria-label={h('tools')} className="grid grid-cols-3 gap-2">
        {tools.map(([label, Icon, run, off]) => <button key={label} type="button" disabled={off} onClick={run} className={cx(SECONDARY, 'gap-1.5 px-1.5 text-[13px]')}><Icon size={15} className="shrink-0" aria-hidden="true" />{label}</button>)}
      </div>
      <p className="text-xs text-ink-muted">{h('cutHint')}</p>
    </div>
  )
}

/** After cutting nothing is selected, so what was cut needs a way back of its own. */
function PasteTool() {
  const h = useTranslations('video.halaman.compact')
  const commands = useCommands()
  if (!useCanPaste()) return null
  return <div className="px-4 pb-3"><button type="button" onClick={commands.paste} className={cx(SECONDARY, 'w-full gap-1.5')}><ClipboardPaste size={16} aria-hidden="true" />{h('paste')}</button></div>
}

/** What the open tool already put in the video, which a laptop shows in its timeline. */
function Placed() {
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.compact')
  const { doc, files, panel, edit, select, seek, pause } = useEditor()
  const nameOf = useMediaName()
  const open = (id: string, startMs: number) => { pause(); seek(frameAtOrAfter(startMs)); select(id) }
  if (panel === 'text' && doc.texts.length) {
    return (
      <ul aria-label={h('texts')} className="mb-4 space-y-2 border-b border-hairline px-4 pb-4">
        {doc.texts.toSorted((a, b) => a.startMs - b.startMs).map((item) => (
          <li key={item.id} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <label htmlFor={`text-${item.id}`} className="mb-1 block text-xs text-ink-muted tabular-nums">{h('textAt', { time: clock(item.startMs) })}</label>
              <textarea id={`text-${item.id}`} rows={item.text.length > 34 ? 2 : 1} maxLength={DOC_LIMITS.text} value={item.text} className={cx(FIELD, 'py-2')}
                onFocus={() => { pause(); seek(frameAtOrAfter(item.startMs + item.durationMs / 2)) }}
                onChange={(event) => edit((now) => ({ ...now, texts: now.texts.map((one) => one.id === item.id ? { ...one, text: event.target.value } : one) }), `${item.id}:text`)} />
            </div>
            <button type="button" aria-label={h('adjustText', { text: item.text })} onClick={() => open(item.id, item.startMs + item.durationMs / 2)} className={cx(SECONDARY, 'mt-5 px-3')}>{h('adjust')}</button>
          </li>
        ))}
      </ul>
    )
  }
  if (panel === 'transitions' && doc.clips.length > 1) return <p className="px-4 pb-3 text-[13px] text-ink-muted">{h('joints')}</p>
  const rows = panel === 'media' || panel === 'shapes' || panel === 'components' || panel === 'effects' ? doc.overlays.filter(({ media }) => (media.kind === 'group' ? 'components' : media.kind === 'adjust' ? 'effects' : media.kind === 'color' ? 'shapes' : 'media') === panel).map((item) => ({ ...item, name: nameOf(item) }))
    : panel === 'music' || panel === 'sfx' ? doc.audio.filter((item) => item.role === panel).map((item) => ({ ...item, name: files[item.assetId]?.title || t(`timeline.${item.role}`) }))
      : panel === 'voice' ? doc.audio.filter((item) => item.role === 'voice' && !item.voice).map((item) => ({ ...item, name: files[item.assetId]?.title || t('timeline.voice') }))
        : []
  if (!rows.length) return null
  return (
    <section className="mb-4 border-b border-hairline px-4 pb-3">
      <h3 className="mb-1 text-[13px] font-semibold text-ink">{h('inVideo')}</h3>
      <ul className="space-y-1">
        {rows.map((item) => (
          <li key={item.id}>
            <button type="button" onClick={() => open(item.id, item.startMs)} className={cx('flex w-full items-center justify-between gap-3 rounded-lg text-left text-sm text-ink', FOCUS)}>
              <span className="min-w-0"><span className="block truncate font-medium">{item.name}</span><span className="block text-xs text-ink-muted tabular-nums">{clock(item.startMs)}–{clock(item.startMs + item.durationMs)}</span></span>
              <span className="shrink-0 text-xs font-semibold text-accent-deep">{h('adjust')}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Empty() {
  const h = useTranslations('video.halaman.compact')
  return (
    <div className="mx-4 mb-4 space-y-2 rounded-xl bg-zinc-100 p-3 text-sm text-ink">
      <p className="font-semibold">{h('empty')}</p>
      <p className="text-[13px] text-ink-muted">{h('emptyText')}</p>
    </div>
  )
}
