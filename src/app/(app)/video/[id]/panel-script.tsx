'use client'

import { AudioLines, ExternalLink, FileText, Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useId, useState, useSyncExternalStore } from 'react'
import { plainUrl } from '@/lib/video/client'
import { isCreditOf } from '@/lib/video/defaults'
import type { VideoDoc } from '@/lib/video/doc'
import { frameAtOrAfter, showClipAt } from '@/lib/video/engine/arrange'
import { VOICE_TEXT_MAX } from '@/lib/video/options'
import { clock, cx, FIELD, FOCUS, PRIMARY, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { RemakeButton, VoiceFailed } from './panel-voice'
import { scenes, type Scene } from './scenes'

/** What `Clip.line` holds; a sentence that has a voice may be longer. */
const LINE_MAX = 400

/** Every scene of the video with the sentence that is read in it (SPEK-UI 8.1). */
export function ScriptPanel() {
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.script')
  const { doc, project, voices, openPanel } = useEditor()
  const rows = scenes(doc)
  const active = useSceneAtPlayhead(rows)
  const { stale } = voices
  if (!rows.length) {
    return (
      <div className="space-y-3 px-4 pt-2 pb-6">
        <FileText size={28} className="text-ink-muted" aria-hidden="true" />
        <p className="text-sm font-semibold text-ink">{h('empty')}</p>
        <p className="text-[13px] leading-relaxed text-ink-muted">{h('emptyHint')}</p>
        <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => openPanel('media')}><Plus size={16} aria-hidden="true" />{h('addMedia')}</button>
        <NewSentence />
      </div>
    )
  }
  return (
    <div className="space-y-3 px-3 pb-6">
      {project.source && (
        <div className="space-y-1.5 px-1 text-xs leading-relaxed text-ink-muted">
          <p>{h('fromNews')}</p>
          <a href={project.source.url} target="_blank" rel="noreferrer" className={cx('inline-flex min-h-8 items-center gap-1 rounded font-semibold text-accent-deep hover:underline', FOCUS)}>{h('source', { name: project.source.source })}<ExternalLink size={13} aria-hidden="true" /></a>
        </div>
      )}
      <VoiceFailed />
      <ol className="space-y-2">
        {rows.map((scene, index) => <SceneRow key={scene.key} scene={scene} number={index + 1} active={active === scene.key} />)}
      </ol>
      <NewSentence />
      {stale.length > 1 && <div className="sticky bottom-0 -mx-3 border-t border-hairline bg-white px-3 py-3"><RemakeButton ids={stale} label={t('audioPanel.remakeSome', { count: stale.length })} strong /></div>}
    </div>
  )
}

/** The scene that shows. Read as a key, so the panel is drawn again only when it changes. */
function useSceneAtPlayhead(rows: readonly Scene[]): string | null {
  const { playhead } = useEditor()
  return useSyncExternalStore(playhead.subscribe, () => rows.findLast((row) => row.startMs <= playhead.get())?.key ?? null, () => null)
}

/** The largest text that starts in the scene: its headline, not the credit in the corner. */
function headline(doc: VideoDoc, { startMs, endMs }: Scene) {
  const credits = doc.clips.map((clip) => clip.credit)
  return doc.texts.filter((item) => item.startMs >= startMs && item.startMs < endMs && item.text.trim() && !credits.some((credit) => isCreditOf(item.text, credit)))
    .reduce<VideoDoc['texts'][number] | null>((best, item) => best && best.style.size * best.transform.scale >= item.style.size * item.transform.scale ? best : item, null)
}

function SceneRow({ scene, number, active }: { scene: Scene; number: number; active: boolean }) {
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.script')
  const { doc, voices, playhead, seek, pause, select, replacePicture } = useEditor()
  const id = useId()
  const { clipId, line, startMs, endMs } = scene
  const target = line ?? clipId!
  const text = voices.textOf(target)
  // Without an audio item the sentence is still only written down.
  const silent = line === null || line === clipId
  const title = headline(doc, scene)
  const go = () => { pause(); seek((clipId ? showClipAt(doc, clipId, -1) : null) ?? frameAtOrAfter(startMs)) }
  const show = () => {
    const now = playhead.get()
    if (now < startMs || now >= endMs) go()
  }
  return (
    <li aria-current={active || undefined} className={cx('space-y-2 rounded-xl border p-2.5', active ? 'border-accent/30 bg-accent-soft/45' : 'border-hairline')}>
      <div className="flex items-center gap-2.5">
        <button type="button" aria-label={h('show', { number })} title={h('show', { number })} onClick={go} className={cx('h-14 w-11 shrink-0 overflow-hidden rounded-md bg-zinc-200', FOCUS)}><ClipPicture clipId={clipId} /></button>
        <div className="min-w-0">
          <label htmlFor={id} className="block text-[13px] font-semibold text-ink">{h('scene', { number })}</label>
          <p className="text-xs text-ink-muted tabular-nums">{h('span', { from: clock(startMs), to: clock(endMs) })}</p>
          {silent && text.trim() && <p className="mt-0.5 text-xs font-medium text-amber-800">{h('silent')}</p>}
        </div>
        {clipId && <button type="button" aria-label={h('changePictureOf', { number })} onClick={() => { go(); replacePicture(clipId) }} className={cx('ml-auto min-h-9 max-w-20 shrink-0 rounded-md px-1.5 text-right text-xs font-semibold text-accent-deep hover:underline', FOCUS)}>{t('kanvas.replace.button')}</button>}
      </div>
      <textarea id={id} rows={text.length > 90 ? 4 : 3} maxLength={silent ? LINE_MAX : VOICE_TEXT_MAX} placeholder={h('placeholder')} disabled={voices.busy.includes(target)} value={text}
        onFocus={show} onChange={(event) => voices.write(target, event.target.value)} className={cx(FIELD, 'py-2 leading-relaxed')} />
      {title && (
        <button type="button" onClick={() => { show(); select(title.id) }} className={cx('flex min-h-8 w-full items-baseline gap-1.5 rounded-md text-left text-xs hover:underline', FOCUS)}>
          <span className="shrink-0 text-ink-muted">{h('onScreen')}</span><span className="truncate font-medium text-ink">{title.text}</span>
        </button>
      )}
      {line !== null && voices.stale.includes(line) && <RemakeButton ids={[line]} label={silent ? h('make') : t('audioPanel.again')} />}
    </li>
  )
}

/** The picture of a clip, small. */
export function ClipPicture({ clipId }: { clipId: string | null }) {
  const { doc, files } = useEditor()
  const media = doc.clips.find((clip) => clip.id === clipId)?.media
  if (!media) return <span className="flex size-full items-center justify-center text-ink-muted"><AudioLines size={18} aria-hidden="true" /></span>
  if (media.kind === 'color') return <span className="block size-full" style={{ background: media.color }} />
  const file = files[media.assetId]
  const picture = file?.posterUrl ?? (file?.kind === 'image' ? file.url : null)
  // eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour, already small
  return picture ? <img src={plainUrl(picture)} alt="" loading="lazy" className="size-full object-cover" /> : null
}

/** One more sentence, at the playhead. */
function NewSentence() {
  const t = useTranslations('video.audioPanel')
  const id = useId()
  const { voices } = useEditor()
  const [text, setText] = useState('')
  const [making, setMaking] = useState(false)
  const add = async () => {
    setMaking(true)
    if (await voices.add(text)) setText('')
    setMaking(false)
  }
  return (
    <div className="space-y-2 border-t border-hairline px-1 pt-4">
      <label htmlFor={id} className="block text-[13px] font-semibold text-ink">{t('new')}</label>
      <textarea id={id} rows={2} maxLength={VOICE_TEXT_MAX} disabled={making} value={text} onChange={(event) => setText(event.target.value)} className={cx(FIELD, 'py-2')} />
      <button type="button" disabled={making || !text.trim()} onClick={() => void add()} className={cx(PRIMARY, 'w-full')}>{t(making ? 'making' : 'make')}</button>
    </div>
  )
}
