'use client'

import { Mic, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useLayoutEffect, useState } from 'react'
import { cx, SECONDARY, Segmented } from './controls'
import { useEditor } from './editor-context'
import { RecordDialog } from './record-dialog'
import { scenes } from './scenes'
import { Sentences, VoiceFailed } from './sentences'
import { TextToAudio } from './text-to-audio'
import { StorageNote, UploadButton, UploadRows } from './uploads'

/** Any text to audio or the owner's own voice, and beside it the sentences the video already has (SPEK-UI 8.7). */
export function VoicePanel() {
  const t = useTranslations('video.audioPanel')
  const { doc, playhead, say, selectedId, voices } = useEditor()
  const [recording, setRecording] = useState(false)
  // Not left open behind the next page: see VideoEditor.
  useLayoutEffect(() => () => setRecording(false), [])
  // The row being written stays while its text is empty.
  const [held, setHeld] = useState<string | null>(null)
  const rows = scenes(doc).filter((scene) => scene.line !== null || scene.key === held)
  const [view, setView] = useState<'new' | 'lines'>(rows.length ? 'lines' : 'new')
  // "Ganti suara" of a sentence in the timeline leads to that sentence.
  const [seen, setSeen] = useState(selectedId)
  if (seen !== selectedId) {
    setSeen(selectedId)
    if (doc.audio.some((item) => item.id === selectedId && item.voice)) setView('lines')
  }
  const lines = view === 'lines' && rows.length > 0
  return (
    <div className="space-y-4 px-4 pb-6">
      {rows.length > 0 && <Segmented label={t('views')} value={view} options={[['lines', t('lines', { count: rows.length })], ['new', t('addNew')]]} onChange={setView} />}
      <VoiceFailed record={() => setRecording(true)} />
      <div hidden={lines} className="space-y-5">
        <TextToAudio />
        <section className="space-y-3">
          <h3 className="text-[13px] font-semibold text-ink">{t('own')}</h3>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={cx(SECONDARY, 'px-2')} onClick={() => setRecording(true)}><Mic size={16} aria-hidden="true" />{t('record')}</button>
            <UploadButton from="voice" recorded accept="audio/*" className={cx(SECONDARY, 'px-2')} done={(file) => { voices.putOwn(file, { atMs: Math.round(playhead.get()) }); say(t('uploaded')) }}><Upload size={16} aria-hidden="true" />{t('upload')}</UploadButton>
          </div>
          <UploadRows from="voice" />
          <StorageNote />
          <p className="text-xs text-ink-muted">{t('ownHint')}</p>
        </section>
      </div>
      {lines && <Sentences rows={rows} open={setHeld} />}
      {recording && <RecordDialog close={() => setRecording(false)} />}
    </div>
  )
}
