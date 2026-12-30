'use client'

import { AudioLines, Check, LoaderCircle, Mic, TriangleAlert, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useLayoutEffect, useState } from 'react'
import { VOICES } from '@/lib/video/options'
import { cx, FOCUS, Note, PRIMARY, SECONDARY, Slider } from './controls'
import { useEditor } from './editor-context'
import { RecordDialog } from './record-dialog'
import { TextToAudio } from './text-to-audio'
import { StorageNote, UploadButton, UploadRows } from './uploads'

/** Any text to audio, who reads the sentences and how fast, or the owner's own voice (SPEK-UI 8.7). */
export function VoicePanel() {
  const t = useTranslations('video.audioPanel')
  const { voices, playhead, say } = useEditor()
  const { reader, setReader, ids, stale, busy } = voices
  const [recording, setRecording] = useState(false)
  // Not left open behind the next page: see VideoEditor.
  useLayoutEffect(() => () => setRecording(false), [])
  const rate = reader.ratePct
  return (
    <div className="space-y-5 px-4 pb-6">
      <TextToAudio />
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-2 text-[13px] font-semibold text-ink">{t('voice')}</legend>
        {VOICES.toReversed().map(({ name, label }) => {
          const on = reader.voice === name
          return (
            <label key={name} className={cx('flex min-h-14 cursor-pointer items-center justify-between rounded-lg border px-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent', on ? 'border-accent bg-accent-soft/50 ring-1 ring-accent' : 'border-hairline hover:border-zinc-300')}>
              <input type="radio" name="reader" checked={on} onChange={() => setReader({ ...reader, voice: name })} className="sr-only" />
              <span><span className="block text-sm font-semibold text-ink">{label}</span><span className="block text-xs text-ink-muted">{t(`sound.${name}`)}</span></span>
              {on && <Check size={16} className="text-accent-deep" aria-hidden="true" />}
            </label>
          )
        })}
      </fieldset>
      <Slider label={t('rate')} min={-50} max={50} step={5} value={rate} show={rate ? `${rate > 0 ? '+' : '−'}${Math.abs(rate)}%` : t('rateNormal')} onChange={(ratePct) => setReader({ ...reader, ratePct })} />
      {ids.length > 0 && (
        <div className="space-y-2">
          <RemakeButton ids={stale.length ? stale : ids} label={t('remakeAll')} strong={stale.length > 0} />
          {stale.length > 0 && !busy.length && <p className="text-xs text-amber-800">{t('waiting', { count: stale.length })}</p>}
        </div>
      )}
      <VoiceFailed record={() => setRecording(true)} />
      <section className="space-y-3 border-t border-hairline pt-5">
        <h3 className="text-[13px] font-semibold text-ink">{t('own')}</h3>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={cx(SECONDARY, 'px-2')} onClick={() => setRecording(true)}><Mic size={16} aria-hidden="true" />{t('record')}</button>
          <UploadButton from="voice" recorded accept="audio/*" className={cx(SECONDARY, 'px-2')} done={(file) => { voices.putOwn(file, { atMs: Math.round(playhead.get()) }); say(t('uploaded')) }}><Upload size={16} aria-hidden="true" />{t('upload')}</UploadButton>
        </div>
        <UploadRows from="voice" />
        <StorageNote />
        <p className="text-xs text-ink-muted">{t('ownHint')}</p>
      </section>
      {recording && <RecordDialog close={() => setRecording(false)} />}
    </div>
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
