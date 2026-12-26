'use client'

import { ArrowLeft, Captions, Clapperboard, Redo2, Type, Undo2, Volume2, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Locale } from '@/i18n/locale-config'
import { errorCode, videoApi } from '@/lib/video/client'
import { insertAudio, insertClip, insertOverlay } from '@/lib/video/compose'
import { newClip, newId } from '@/lib/video/defaults'
import { VIDEO_FPS, VIDEO_MAX_MS, type VideoDoc } from '@/lib/video/doc'
import { clipSpans, duplicate, MIN_ITEM_MS, remove, reorderClip, split } from '@/lib/video/engine'
import type { VideoErrorCode, VideoMedia, VideoProjectDetail } from '@/lib/video/options'
import { docDurationMs } from '@/lib/video/timeline'
import { ALERT, cx, FOCUS, IconButton, PRIMARY, SECONDARY } from './controls'
import { Inspector } from './inspector'
import { MediaPanel, type MediaActions } from './media-panel'
import { AudioPanel, CaptionPanel, TextPanel } from './panels'
import { Preview } from './preview'
import { PublishDialog } from './publish-dialog'
import { TimelineView } from './timeline-view'
import { usePlayer } from './use-player'
import { useProject, type SaveState } from './use-project'

const PANELS = [['media', Clapperboard], ['text', Type], ['captions', Captions], ['audio', Volume2]] as const
type PanelId = (typeof PANELS)[number][0]
/** Links to files hold for an hour. */
const RENEW_MS = 45 * 60_000

export function VideoEditor({ project, locale, reload }: { project: VideoProjectDetail; locale: Locale; reload: () => Promise<void> }) {
  const t = useTranslations('video')
  const router = useRouter()
  const { doc, latest, revision, save, flush, edit, undo, redo, canUndo, canRedo } = useProject(project)
  const [selected, setSelected] = useState<string | null>(null)
  const [panel, setPanel] = useState<PanelId>('media')
  const [notice, setNotice] = useState<string | null>(null)
  const [finishAt, setFinishAt] = useState<number | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { files, addFiles, renew } = useFiles(project.media)
  const assets = useMemo(() => Object.fromEntries(Object.values(files).flatMap((file) => file.url ? [[file.id, { url: file.url, kind: file.kind }]] : [])), [files])
  const { state, playhead, seek, pause, toggle } = usePlayer(canvas, doc, assets, (assetId) => { if (assetId) renew() })
  const total = docDurationMs(doc)
  // What was selected may be gone after an undo.
  const selectedId = [doc.clips, doc.overlays, doc.texts, doc.audio].some((track) => track.some((item) => item.id === selected)) ? selected : null

  const actions = {
    split: () => {
      const now = latest()
      const at = Math.round(playhead.get())
      const item = [...now.overlays, ...now.texts, ...now.audio].find((one) => one.id === selectedId)
      const clip = clipSpans(now).find((span) => at >= span.startMs && at < span.endMs)
      const [target, startMs, endMs] = item ? [item.id, item.startMs, item.startMs + item.durationMs] : clip ? [clip.clip.id, clip.startMs, clip.endMs] : [null, 0, 0]
      // Too close to an edge there is nothing to cut off.
      if (target && at - startMs >= MIN_ITEM_MS && endMs - at >= MIN_ITEM_MS) edit((before) => split(before, target, at, newId()))
    },
    copy: () => {
      if (!selectedId) return
      const id = newId()
      const next = duplicate(latest(), selectedId, id)
      if (docDurationMs(next) > VIDEO_MAX_MS) return setNotice(t('editor.full'))
      edit(() => next)
      setSelected(id)
    },
    remove: () => { if (selectedId) edit((now) => remove(now, selectedId)) },
    move: (by: -1 | 1) => { if (selectedId) edit((now) => reorderClip(now, selectedId, now.clips.findIndex((clip) => clip.id === selectedId) + by)) },
  }
  const put = (made: { doc: VideoDoc; id: string } | null, file?: VideoMedia) => {
    if (!made) return setNotice(t('editor.full'))
    if (file) addFiles([file])
    setNotice(null)
    edit(() => made.doc)
    setSelected(made.id)
  }
  const chosen = doc.clips.find((clip) => clip.id === selectedId) ?? doc.overlays.find((item) => item.id === selectedId)
  const media: MediaActions = {
    addClip: (file) => put(insertClip(latest(), file, playhead.get()), file),
    addOverlay: (file) => put(insertOverlay(latest(), file, playhead.get()), file),
    addAudio: (file, role) => put(insertAudio(latest(), role, { assetId: file.id, durationMs: file.durationMs }, role === 'music' ? 0 : playhead.get()), file),
    addColor: () => {
      const now = latest()
      const clip = newClip({ kind: 'color', color: '#6558f5' })
      put(docDurationMs(now) + clip.durationMs > VIDEO_MAX_MS ? null : { doc: { ...now, clips: [...now.clips, clip] }, id: clip.id })
    },
    replace: chosen ? (file) => {
      addFiles([file])
      const place = <T extends { id: string; durationMs: number }>(item: T): T => item.id !== chosen.id ? item : {
        ...item, media: file.kind === 'video' ? { kind: 'video', assetId: file.id, trimStartMs: 0, speed: 1, volume: 0 } : { kind: 'image', assetId: file.id },
        ...('credit' in item && { credit: file.credit, sourceUrl: file.sourceUrl }),
      }
      edit((now) => ({ ...now, clips: now.clips.map(place), overlays: now.overlays.map(place) }))
    } : null,
  }

  useShortcuts({
    ' ': toggle, Delete: actions.remove, Backspace: actions.remove, s: actions.split, 'mod+d': actions.copy, 'mod+z': undo, 'mod+shift+z': redo, 'mod+y': redo,
    ArrowLeft: () => seek(Math.max(0, playhead.get() - 1000 / VIDEO_FPS)), ArrowRight: () => seek(Math.min(total, playhead.get() + 1000 / VIDEO_FPS)),
  }, finishAt === null)

  const copyMine = async () => {
    try {
      const { id } = await videoApi<{ id: string }>('projects', { method: 'POST', body: { title: t('list.copyTitle', { title: project.title }), ratio: latest().ratio } })
      const made = await videoApi<{ project: VideoProjectDetail }>(`projects/${id}`)
      await videoApi(`projects/${id}`, { method: 'PUT', body: { revision: made.project.revision, doc: latest() } })
      router.push(`/video/${id}`)
    } catch (cause) {
      setNotice(t(`errors.${errorCode(cause)}`))
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-hairline px-3 py-2">
        <Link href="/video" aria-label={t('editor.back')} title={t('editor.back')} className={cx('inline-flex size-9 items-center justify-center rounded-lg text-ink hover:bg-zinc-100', FOCUS)}><ArrowLeft size={18} aria-hidden="true" /></Link>
        <Title id={project.id} title={project.title} onError={(code) => setNotice(t(`errors.${code}`))} />
        <SaveLabel save={save} retry={() => void flush()} />
        <div className="ml-auto flex items-center gap-1">
          <IconButton icon={Undo2} label={t('editor.undo')} keys="Ctrl+Z" disabled={!canUndo} onClick={undo} />
          <IconButton icon={Redo2} label={t('editor.redo')} keys="Ctrl+Shift+Z" disabled={!canRedo} onClick={redo} />
          <button type="button" className={PRIMARY} disabled={!total} onClick={() => { pause(); setFinishAt(playhead.get()) }}>{t('editor.finish')}</button>
        </div>
      </header>
      {save.state === 'conflict' && (
        <div role="alert" className="flex shrink-0 flex-wrap items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="min-w-60 flex-1"><strong>{t('editor.conflictTitle')}.</strong> {t('editor.conflictText')}</p>
          <button type="button" className={SECONDARY} onClick={() => void reload()}>{t('editor.conflictLoad')}</button>
          <button type="button" className={SECONDARY} onClick={() => void copyMine()}>{t('editor.conflictCopy')}</button>
        </div>
      )}
      {notice && <div role="alert" className={cx(ALERT, 'm-2 flex shrink-0 items-center justify-between gap-2 py-1')}>{notice}<IconButton icon={X} label={t('editor.dismiss')} onClick={() => setNotice(null)} /></div>}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:grid lg:grid-cols-[320px_minmax(0,1fr)_300px] lg:grid-rows-[minmax(0,1fr)_minmax(220px,38%)] lg:overflow-hidden">
        <section aria-label={t('editor.tools')} className={cx('flex min-h-0 flex-col border-hairline max-lg:border-t lg:order-none lg:border-r', selectedId ? 'order-4' : 'order-3')}>
          <div className="sticky top-0 z-10 grid shrink-0 grid-cols-4 border-b border-hairline bg-white">
            {PANELS.map(([key, Icon]) => (
              <button key={key} type="button" aria-pressed={panel === key} onClick={() => setPanel(key)} className={cx('flex min-h-12 flex-col items-center justify-center gap-0.5 border-b-2 text-xs font-medium', panel === key ? 'border-accent text-accent-deep' : 'border-transparent text-ink-muted hover:text-ink', FOCUS)}>
                <Icon size={18} aria-hidden="true" />{t(`editor.${key}`)}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 lg:overflow-y-auto">
            {/* These two stay alive behind another tab: an upload or a recording goes on. */}
            <div hidden={panel !== 'media'}><MediaPanel actions={media} /></div>
            <div hidden={panel !== 'audio'}><AudioPanel {...{ doc, files, addFiles, edit, playhead }} select={setSelected} /></div>
            {panel === 'text' && <TextPanel {...{ playhead, edit, locale }} select={setSelected} />}
            {panel === 'captions' && <CaptionPanel {...{ doc, edit, seek, locale }} />}
            {project.source && <p className="px-4 py-3 text-xs text-ink-muted">{t('editor.source', { source: project.source.source })}. <a href={project.source.url} target="_blank" rel="noreferrer" className={cx('underline', FOCUS)}>{project.source.title}</a></p>}
          </div>
        </section>
        <div className="order-1 h-[52dvh] shrink-0 lg:order-none lg:h-auto lg:min-h-0 [&>section]:h-full">
          <Preview {...{ canvas, doc, playhead, state, toggle, selectedId, edit, total }} select={setSelected} />
        </div>
        <aside aria-label={t('editor.project')} className={cx('min-h-0 border-hairline max-lg:border-t lg:order-none lg:overflow-y-auto lg:border-l', selectedId ? 'order-3' : 'order-4')}>
          <Inspector {...{ doc, selectedId, files, edit, locale }} />
        </aside>
        <div className="order-2 h-64 shrink-0 lg:order-none lg:col-span-3 lg:h-auto lg:min-h-0 [&>section]:h-full">
          <TimelineView {...{ doc, files, playhead, selectedId, seek, edit, actions }} playing={state === 'playing'} select={setSelected} openCaptions={() => setPanel('captions')} />
        </div>
      </div>
      {finishAt !== null && <PublishDialog {...{ project, doc, revision, locale, flush }} coverAtMs={finishAt} close={() => setFinishAt(null)} />}
    </div>
  )
}

/** The files the document may name, with links that are asked again before or when they run out. */
function useFiles(first: VideoMedia[]) {
  const [files, setFiles] = useState<Record<string, VideoMedia>>(() => Object.fromEntries(first.map((file) => [file.id, file])))
  const ids = useRef<string[]>([])
  const asked = useRef(0)
  useEffect(() => { ids.current = Object.keys(files) }, [files])
  const addFiles = useCallback((more: VideoMedia[]) => setFiles((before) => ({ ...before, ...Object.fromEntries(more.map((file) => [file.id, file])) })), [])
  const renew = useCallback(async () => {
    // A file that stays broken would otherwise be asked for without end.
    if (!ids.current.length || Date.now() - asked.current < 60_000) return
    asked.current = Date.now()
    for (let i = 0; i < ids.current.length; i += 100) {
      const answer = await videoApi<{ media: VideoMedia[] }>(`media?ids=${ids.current.slice(i, i + 100).join(',')}`).catch(() => null)
      if (answer) addFiles(answer.media)
    }
  }, [addFiles])
  useEffect(() => {
    const timer = setInterval(() => void renew(), RENEW_MS)
    return () => clearInterval(timer)
  }, [renew])
  return { files, addFiles, renew }
}

/** Keys work unless something is being typed or a control needs the key itself. */
function useShortcuts(keys: Record<string, () => void>, on: boolean) {
  const now = useRef(keys)
  useEffect(() => { now.current = keys })
  useEffect(() => {
    if (!on) return
    const press = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (event.defaultPrevented || event.altKey || target?.closest('input, textarea, select, [contenteditable="true"], dialog, [role="dialog"], [role="listbox"]')) return
      if (event.key === ' ' && target?.closest('button:not([data-item]), a')) return
      const mod = event.metaKey || event.ctrlKey
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const action = now.current[`${mod ? 'mod+' : ''}${mod && event.shiftKey ? 'shift+' : ''}${key}`]
      if (!action) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [on])
}

function Title({ id, title, onError }: { id: string; title: string; onError: (code: VideoErrorCode) => void }) {
  const t = useTranslations('video.editor')
  const saved = useRef(title)
  return (
    <input defaultValue={title} maxLength={120} aria-label={t('name')} className={cx('h-9 w-40 min-w-0 rounded-lg border border-transparent px-2 text-sm font-semibold text-ink hover:border-hairline sm:w-64', FOCUS)}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
      onBlur={(event) => {
        const next = event.target.value.trim()
        if (!next || next === saved.current) { event.target.value = saved.current; return }
        saved.current = next
        videoApi(`projects/${id}`, { method: 'PATCH', body: { title: next } }).catch((cause: unknown) => onError(errorCode(cause)))
      }} />
  )
}

function SaveLabel({ save, retry }: { save: SaveState; retry: () => void }) {
  const t = useTranslations('video')
  if (save.state === 'conflict') return null
  if (save.state === 'error') {
    return (
      <span role="alert" className="flex items-center gap-2 text-xs text-red-700">
        {t('editor.saveFailed', { reason: t(`errors.${save.error ?? 'server'}`) })}
        <button type="button" onClick={retry} className={cx('font-semibold underline', FOCUS)}>{t('editor.saveRetry')}</button>
      </span>
    )
  }
  return <span role="status" className="text-xs text-ink-muted">{t(`editor.${save.state === 'dirty' ? 'unsaved' : save.state}`)}</span>
}
