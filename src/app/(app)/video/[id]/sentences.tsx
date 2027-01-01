'use client'

import { AudioLines, ExternalLink, LoaderCircle, TriangleAlert } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useId, useSyncExternalStore } from 'react'
import { frameAtOrAfter, showClipAt } from '@/lib/video/engine/arrange'
import { VOICE_TEXT_MAX, VOICES } from '@/lib/video/options'
import { ClipPicture } from './clip-picture'
import { clock, cx, FIELD, FOCUS, Note, PRIMARY, SECONDARY, Select, Slider } from './controls'
import { useEditor } from './editor-context'
import type { Scene } from './scenes'

/** What `Clip.line` holds; a sentence that has a voice may be longer. */
const LINE_MAX = 400

/** Every sentence that is read in the video, who reads them and how fast. `open` keeps a row whose text was just emptied. */
export function Sentences({ rows, open }: { rows: readonly Scene[]; open: (key: string) => void }) {
  const t = useTranslations('video.audioPanel')
  const { project, voices } = useEditor()
  const { reader, setReader, stale } = voices
  const active = useSceneAtPlayhead(rows)
  const rate = reader.ratePct
  return (
    <div className="space-y-4">
      {project.source && (
        <div className="space-y-1.5 text-xs leading-relaxed text-ink-muted">
          <p>{t('fromNews')}</p>
          <a href={project.source.url} target="_blank" rel="noreferrer" className={cx('inline-flex min-h-8 items-center gap-1 rounded font-semibold text-accent-deep hover:underline', FOCUS)}>{t('source', { name: project.source.source })}<ExternalLink size={13} aria-hidden="true" /></a>
        </div>
      )}
      <Select label={t('voice')} value={reader.voice} options={VOICES.toReversed().map(({ name, label }) => [name, `${label} · ${t(`sound.${name}`)}`] as const)} onChange={(voice) => setReader({ ...reader, voice })} />
      <Slider label={t('rate')} min={-50} max={50} step={5} value={rate} show={rate ? `${rate > 0 ? '+' : '−'}${Math.abs(rate)}%` : t('rateNormal')} onChange={(ratePct) => setReader({ ...reader, ratePct })} />
      <ol className="space-y-2">
        {rows.map((scene, index) => <Row key={scene.key} scene={scene} number={index + 1} active={active === scene.key} open={open} />)}
      </ol>
      {stale.length > 1 && <div className="sticky bottom-0 -mx-4 border-t border-hairline bg-white px-4 py-3"><RemakeButton ids={stale} label={t('remakeSome', { count: stale.length })} strong /></div>}
    </div>
  )
}

/** The scene that shows. Read as a key, so the panel is drawn again only when it changes. */
function useSceneAtPlayhead(rows: readonly Scene[]): string | null {
  const { playhead } = useEditor()
  return useSyncExternalStore(playhead.subscribe, () => rows.findLast((row) => row.startMs <= playhead.get())?.key ?? null, () => null)
}

function Row({ scene, number, active, open }: { scene: Scene; number: number; active: boolean; open: (key: string) => void }) {
  const t = useTranslations('video.audioPanel')
  const { doc, voices, playhead, seek, pause } = useEditor()
  const id = useId()
  const { key, clipId, line, startMs, endMs } = scene
  const target = line ?? clipId!
  const text = voices.textOf(target)
  // Without an audio item the sentence is still only written down.
  const silent = line === null || line === clipId
  const go = () => { pause(); seek((clipId ? showClipAt(doc, clipId, -1) : null) ?? frameAtOrAfter(startMs)) }
  const show = () => {
    open(key)
    const now = playhead.get()
    if (now < startMs || now >= endMs) go()
  }
  return (
    <li aria-current={active || undefined} className={cx('space-y-2 rounded-xl border p-2.5', active ? 'border-accent/30 bg-accent-soft/45' : 'border-hairline')}>
      <div className="flex items-center gap-2.5">
        <button type="button" aria-label={t('show', { number })} title={t('show', { number })} onClick={go} className={cx('h-14 w-11 shrink-0 overflow-hidden rounded-md bg-zinc-200', FOCUS)}><ClipPicture clipId={clipId} /></button>
        <div className="min-w-0">
          <label htmlFor={id} className="block text-[13px] font-semibold text-ink">{t('line', { number })}</label>
          <p className="text-xs text-ink-muted tabular-nums">{t('span', { from: clock(startMs), to: clock(endMs) })}</p>
          {silent && text.trim() && <p className="mt-0.5 text-xs font-medium text-amber-800">{t('silent')}</p>}
        </div>
      </div>
      <textarea id={id} rows={text.length > 90 ? 4 : 3} maxLength={silent ? LINE_MAX : VOICE_TEXT_MAX} placeholder={t('speakHint')} disabled={voices.busy.includes(target)} value={text}
        onFocus={show} onChange={(event) => voices.write(target, event.target.value)} className={cx(FIELD, 'py-2 leading-relaxed')} />
      {line !== null && voices.stale.includes(line) && <RemakeButton ids={[line]} label={t(silent ? 'make' : 'again')} />}
    </li>
  )
}

/** Has these sentences spoken (again). */
export function RemakeButton({ ids, label, strong }: { ids: readonly string[]; label: string; strong?: boolean }) {
  const t = useTranslations('video.audioPanel')
  const { voices } = useEditor()
  const { busy, total } = voices
  const mine = busy.some((id) => ids.includes(id))
  return (
    <button type="button" disabled={busy.length > 0 || !ids.length} onClick={() => void voices.remake(ids)} className={cx(strong ? PRIMARY : SECONDARY, 'w-full')}>
      {mine ? <><LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /><span aria-live="polite">{total > 1 ? t('makingOf', { at: total - busy.length + 1, total }) : t('making')}</span></> : <><AudioLines size={16} aria-hidden="true" />{label}</>}
    </button>
  )
}

/** Why a sentence has no voice yet; the sentence itself is kept. */
export function VoiceFailed({ record }: { record?: () => void }) {
  const t = useTranslations('video')
  const { voices } = useEditor()
  const { failed } = voices
  return failed && (
    <Note tone="bad" icon={TriangleAlert} title={t('audioPanel.failed')} text={t(`errors.${failed.error}`)}>
      {failed.ids.length > 0 && <button type="button" className={cx(SECONDARY, 'h-9', FOCUS)} onClick={() => void voices.remake(failed.ids)}>{t('audioPanel.retry')}</button>}
      {record && <button type="button" className={cx(SECONDARY, 'h-9')} onClick={record}>{t('audioPanel.recordSelf')}</button>}
    </Note>
  )
}
