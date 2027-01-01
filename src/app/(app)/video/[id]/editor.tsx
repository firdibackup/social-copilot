'use client'

import { LoaderCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useVideoLibrary } from '@/components/use-video-library'
import type { Locale } from '@/i18n/locale-config'
import { formatDateTime } from '@/lib/format'
import { errorCode, videoApi } from '@/lib/video/client'
import { cutByLimit, insertAudio, insertClip, insertMusic, insertOverlay, replaceFile, stockCredit } from '@/lib/video/compose'
import { newClip } from '@/lib/video/defaults'
import { VIDEO_MAX_MS, type VideoDoc } from '@/lib/video/doc'
import { animMs } from '@/lib/video/engine/anim'
import { frameAtOrAfter, showClipAt } from '@/lib/video/engine/arrange'
import { CAPTIONS_ID } from '@/lib/video/engine/boxes'
import { withGroups } from '@/lib/video/engine/groups'
import type { VideoMedia, VideoProjectDetail } from '@/lib/video/options'
import { docDurationMs } from '@/lib/video/timeline'
import { Compact } from './compact'
import { cx, SECONDARY } from './controls'
import { EditorContext, useEditor, type Editor, type FinishGoal, type PanelId, type Tone } from './editor-context'
import { Header } from './header'
import { Inspector } from './inspector'
import { LeftPanel } from './left-panel'
import { DropZone } from './drop-zone'
import type { MediaActions } from './media-panel'
import { Preview } from './preview'
import { PublishDialog } from './publish-dialog'
import { scenes } from './scenes'
import { shortcuts, useShortcuts } from './shortcuts'
import { Tips } from './tips'
import { SideFrame, TimelineFrame } from './timeline-frame'
import { TimelineView } from './timeline-view'
import { coverAt } from '@/lib/video/cover'
import { useTheme } from './theme'
import { itemActions } from './use-actions'
import { useCutouts } from './use-cutouts'
import { useFiles } from './use-files'
import { useFocus, useWayIn, Whole } from './use-focus'
import { usePlayer } from './use-player'
import { useProject } from './use-project'
import { useRender } from './use-render'
import { useVoices } from './use-voices'

const WIDE = '(min-width: 1024px)'
const watchWidth = (changed: () => void) => {
  const media = window.matchMedia(WIDE)
  media.addEventListener('change', changed)
  return () => media.removeEventListener('change', changed)
}

/** The frame of the editor: it holds what the parts share and puts them in their places. */
export function VideoEditor({ project, locale, reload }: { project: VideoProjectDetail; locale: Locale; reload: () => Promise<void> }) {
  const t = useTranslations('video')
  const { files, addFiles, renew } = useFiles(project.media)
  const { doc: rootDoc, latest: latestRoot, revision, save, flush, hold, edit: editRoot, undo, redo, canUndo, canRedo } = useProject(project, useCallback((assetId: string) => files[assetId]?.durationMs, [files]))
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null)
  const say = useCallback((text: string, tone: Tone = 'info') => setMessage({ text, tone }), [])
  const full = () => say(t('editor.full'), 'bad')
  const focus = useFocus({ doc: rootDoc, latest: latestRoot, edit: editRoot }, full)
  const { doc, latest, edit } = focus
  const [picked, setPicked] = useState<readonly string[]>([])
  // An automatic reel opens at its sentences.
  const [firstPanel] = useState<PanelId>(() => scenes(project.doc).some((scene) => scene.line !== null) ? 'voice' : 'media')
  const [panel, setPanel] = useState(firstPanel)
  const [coverAside, setCoverAside] = useState(false)
  const [replacing, setReplacing] = useState<string | null>(null)
  const [cover, setCover] = useState(project.cover)
  const [finishAt, setFinishAt] = useState<number | null>(null)
  const [finishGoal, setFinishGoal] = useState<FinishGoal>('schedule')
  // Next keeps the editor alive after it is left. A modal left open here would block every click on the next page.
  useLayoutEffect(() => () => setFinishAt(null), [])
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const assets = useMemo(() => Object.fromEntries(Object.values(files).flatMap((file) => file.url ? [[file.id, { url: file.url, kind: file.kind }]] : [])), [files])
  const { state, playhead, seek, pause, toggle } = usePlayer(canvas, doc, assets, (assetId) => { if (assetId) renew() })
  const render = useRender(project, flush)
  const library = useVideoLibrary()
  const voices = useVoices({ doc: rootDoc, latest: latestRoot, edit: editRoot, files, addFiles })
  const theme = useTheme()
  const wide = useSyncExternalStore(watchWidth, () => window.matchMedia(WIDE).matches, () => true)

  const total = docDurationMs(doc)
  const root = { doc: rootDoc, latest: latestRoot, edit: editRoot, total: docDurationMs(rootDoc) }
  // What is being made is what goes out, so nothing changes under it.
  const making = render.job !== null || render.starting
  const locked = save.state === 'conflict' || making
  useEffect(() => hold(making), [hold, making])
  const cutouts = useCutouts({ latest: latestRoot, edit: editRoot, addFiles, locked, say })
  // What was selected may be gone after an undo.
  const known = new Set([doc.clips, doc.overlays, doc.texts, doc.audio].flatMap((track) => track.map((item) => item.id)))
  if (doc.captions.words.length) known.add(CAPTIONS_ID)
  const selection = picked.filter((id) => known.has(id))
  const selectedId = selection.at(-1) ?? null
  const select = (ids: string | readonly string[] | null) => setPicked(ids === null ? [] : withGroups(latest(), typeof ids === 'string' ? [ids] : ids))
  const wayIn = useWayIn({ focus, latestRoot, playhead, seek, pause, select })
  const replacePicture = (clipId: string | null) => { setReplacing(clipId); if (clipId) select(clipId) }

  const put = (made: { doc: VideoDoc; id: string } | null, file?: VideoMedia, done?: string) => {
    if (!made) return full()
    if (file) addFiles([file])
    edit(() => made.doc)
    select(made.id)
    if (done) say(done)
  }
  /** On to a new clip: it is what the owner sees, and the next file comes behind it instead of in front of it. */
  const showAdded = ({ doc: next, id }: { doc: VideoDoc; id: string }) => seek(showClipAt(next, id, -1) ?? 0)
  /** What to say after a film went in: that its end is missing, when the video had no room for all of it. */
  const saidOf = (file: VideoMedia, item: { durationMs: number } | undefined, done: string) =>
    item && cutByLimit(file, item.durationMs) ? t('media.addedCut', { seconds: Math.floor(item.durationMs / 1000) }) : done
  const labelled = <T extends VideoMedia | undefined>(file: T, now: VideoDoc): T => (file && project.source ? stockCredit(now, file, t('reelLabel.illustration')) : file)
  const chosen = doc.clips.find((clip) => clip.id === selectedId) ?? doc.overlays.find((item) => item.id === selectedId)
  const media: MediaActions = {
    addClip: (file, atMs) => {
      const now = latest()
      const made = insertClip(now, labelled(file, now), atMs ?? playhead.get(), atMs !== undefined)
      put(made, file, saidOf(file, made?.doc.clips.find(({ id }) => id === made.id), t(now.clips.length ? 'media.addedClip' : 'media.addedFirst')))
      if (made) showAdded(made)
    },
    addOverlay: (file, atMs) => {
      const made = insertOverlay(latest(), labelled(file, latest()), atMs ?? playhead.get())
      const item = made.doc.overlays.find(({ id }) => id === made.id)!
      put(made, file, saidOf(file, item, t('media.addedOverlay')))
      // Past the way it comes in, where it can be seen and moved.
      seek(frameAtOrAfter(item.startMs + animMs(item.durationMs)))
    },
    addAudio: (file, role, atMs) => {
      const sound = { assetId: file.id, durationMs: file.durationMs }
      if (role === 'music') put(insertMusic(latest(), sound, atMs), file, t('media.addedMusic'))
      else put(insertAudio(latest(), role, sound, atMs ?? playhead.get()), file, t('media.addedSfx'))
    },
    addColor: () => {
      const now = latest()
      const clip = newClip({ kind: 'color', color: '#6558f5' })
      if (docDurationMs(now) + clip.durationMs > VIDEO_MAX_MS) return full()
      const made = { doc: { ...now, clips: [...now.clips, clip] }, id: clip.id }
      put(made)
      showAdded(made)
    },
    replace: chosen ? (file) => {
      addFiles([file])
      const shown = 'credit' in chosen ? chosen.credit : 'assetId' in chosen.media ? labelled(files[chosen.media.assetId], doc)?.credit ?? '' : ''
      edit((now) => replaceFile(now, chosen.id, labelled(file, now), shown, 'media' in chosen && 'assetId' in chosen.media && !!files[chosen.media.assetId]?.cut))
    } : null,
  }

  const editor: Editor = {
    project, locale, doc, latest, edit, root, path: focus.path.map((id, at) => ({ id, name: focus.names[at] })), openComponent: wayIn.open, closeComponent: (depth = focus.path.length - 1) => { wayIn.close(Math.max(0, depth)) },
    undo, redo, canUndo, canRedo, save, revision, flush, locked,
    selection, selectedId, select, toggleSelected: (id) => { const all = withGroups(doc, [id]); select(selection.includes(id) ? selection.filter((one) => !all.includes(one)) : [...selection, id]) }, replacing, replacePicture,
    canvasRef: setCanvas, state, playing: state === 'playing', playhead, seek, pause, toggle, total,
    files, addFiles, actions: itemActions({ selection, latest, playhead, edit, select, full, gone: (count) => say(t('kanvas.deletedWith', { count })) }), media, library, voices, cutouts,
    // A laptop shows the cover on the right, beside the settings of the whole video.
    panel: wide && panel === 'cover' ? firstPanel : panel,
    openPanel: (id) => { if (wide && id === 'cover') { select(null); setCoverAside(true) } else setPanel(id) },
    coverOpen: wide ? coverAside && !selection.length : panel === 'cover', setCoverOpen: setCoverAside, say, render, cover, setCover,
    finishAt, finishGoal, openFinish: (goal = finishGoal) => {
      // The finished video is the whole project's.
      const at = wayIn.close(0) || coverAt(rootDoc)
      pause()
      if (!focus.path.length) seek(at)
      setFinishGoal(goal)
      setFinishAt(at)
    }, closeFinish: () => setFinishAt(null),
  }
  useShortcuts(shortcuts(editor), finishAt === null)

  return (
    <EditorContext value={editor}>
      <div data-theme={theme} className="video-editor fixed inset-0 z-[45] flex h-dvh flex-col bg-[var(--editor-back)]">
        <Header />
        <Tips />
        {save.state === 'conflict' ? <Whole><ConflictBar reload={reload} /></Whole> : making && <Whole><MakingBar /></Whole>}
        {wide ? (
          <div className="flex min-h-0 flex-1 flex-col gap-1 p-1">
            <div className="flex min-h-0 flex-1 gap-1">
              <SideFrame side="left"><LeftPanel /></SideFrame>
              <div className="min-w-0 flex-1 overflow-hidden rounded-lg [&>section]:h-full"><Preview /></div>
              <SideFrame side="right"><aside aria-label={t('editor.project')} inert={locked} className={cx('h-full overflow-y-auto rounded-lg bg-white', locked && 'opacity-50')}><Inspector cover /></aside></SideFrame>
            </div>
            <TimelineFrame><TimelineView key={focus.path.join()} /></TimelineFrame>
          </div>
        ) : <Compact />}
        <DropZone />
        {message && <Toast key={message.text} {...message} close={() => setMessage(null)} />}
        <Whole><PublishDialog /></Whole>
      </div>
    </EditorContext>
  )
}

function ConflictBar({ reload }: { reload: () => Promise<void> }) {
  const t = useTranslations('video')
  const router = useRouter()
  const { project, latest, say } = useEditor()
  const copyMine = async () => {
    try {
      const { id } = await videoApi<{ id: string }>('projects', { method: 'POST', body: { title: t('list.copyTitle', { title: project.title }), ratio: latest().ratio } })
      const made = await videoApi<{ project: VideoProjectDetail }>(`projects/${id}`)
      await videoApi(`projects/${id}`, { method: 'PUT', body: { revision: made.project.revision, doc: latest() } })
      router.push(`/video/${id}`)
    } catch (cause) {
      say(t(`errors.${errorCode(cause)}`), 'bad')
    }
  }
  return (
    <div role="alert" className="flex shrink-0 flex-wrap items-center gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-950">
      <p className="min-w-60 flex-1">{t('editor.conflict')}</p>
      <button type="button" className={cx(SECONDARY, 'h-9')} onClick={() => void reload().catch((cause: unknown) => say(t(`errors.${errorCode(cause)}`), 'bad'))}>{t('editor.conflictLoad')}</button>
      <button type="button" className={cx(SECONDARY, 'h-9')} onClick={() => void copyMine()}>{t('editor.conflictCopy')}</button>
    </div>
  )
}

/** The video is being made: how far it is, when it goes out, and what can be done meanwhile. */
function MakingBar() {
  const t = useTranslations('video.editor.makingBar')
  const { render: { job, cancel }, openFinish, locale } = useEditor()
  const router = useRouter()
  const [cancelling, setCancelling] = useState(false)
  const plan = job?.plan
  const goesOut = !plan ? 'locked' : plan.now ? 'now' : plan.at ? 'at' : 'draft'
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 bg-accent-soft px-4 py-2 text-sm text-ink">
      <LoaderCircle size={18} className="shrink-0 animate-spin text-accent-deep motion-reduce:animate-none" aria-hidden="true" />
      <p className="min-w-52 flex-1">
        <strong className="font-semibold">{job?.status === 'running' ? t('making', { percent: job.progress }) : t('waiting')}</strong>{' '}
        <span className="text-ink-muted">{t(goesOut, { when: plan?.at ? formatDateTime(new Date(plan.at), locale) : '' })}</span>
      </p>
      {plan ? <button type="button" className={cx(SECONDARY, 'h-9 max-lg:h-11')} onClick={() => router.push('/kalender?tampilan=daftar')}>{t('calendar')}</button>
        : job && <button type="button" className={cx(SECONDARY, 'h-9 max-lg:h-11')} onClick={() => openFinish('schedule')}>{t('schedule')}</button>}
      {job && <button type="button" disabled={cancelling} className={cx(SECONDARY, 'h-9 max-lg:h-11')} onClick={() => { setCancelling(true); void cancel().finally(() => setCancelling(false)) }}>{t('cancel')}</button>}
    </div>
  )
}

function Toast({ text, tone, close }: { text: string; tone: Tone; close: () => void }) {
  const end = useRef(close)
  useEffect(() => { end.current = close })
  useEffect(() => {
    const timer = setTimeout(() => end.current(), tone === 'bad' ? 7000 : 3500)
    return () => clearTimeout(timer)
  }, [tone])
  return <p role={tone === 'bad' ? 'alert' : 'status'} className="fixed bottom-6 left-1/2 z-50 max-w-[min(100vw-2rem,30rem)] -translate-x-1/2 rounded-lg bg-[#171827] px-4 py-2.5 text-sm font-medium text-white shadow-lg">{text}</p>
}
