'use client'

import { Mic, Square } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { errorCode, followJob, followMedia, uploadVideoFile, videoApi } from '@/lib/video/client'
import { insertAudio, insertVoice, replaceVoice, type SpokenPart } from '@/lib/video/compose'
import type { AudioItem } from '@/lib/video/doc'
import { clipSpans } from '@/lib/video/engine'
import { VOICE_TEXT_MAX, VOICES, type VideoErrorCode, type VideoMedia, type VoiceName } from '@/lib/video/options'
import { ALERT, clock, cx, FIELD, FOCUS, Group, PRIMARY, SECONDARY, Select, Slider } from './controls'
import { useEditor, type Editor } from './editor-context'

/** `say`: the line's own reading, as long as its words stay the same (see spoken.ts). */
interface Said { text: string; say?: string; voice: VoiceName; ratePct: number }
const withSay = ({ say }: Said) => say ? { say } : {}
/** Has a line spoken; the file is ready to play when this returns. */
async function speak(said: Said): Promise<{ spoken: SpokenPart; file: VideoMedia }> {
  const { jobId } = await videoApi<{ jobId: string }>('voice', { method: 'POST', body: { ...said, text: said.say ?? said.text } })
  const spoken = (await followJob(jobId)).result as SpokenPart
  return { spoken, file: await followMedia(spoken.assetId) }
}

type VoicePart = Pick<Editor, 'files' | 'addFiles' | 'edit' | 'select' | 'playhead'>

/** Panel Suara: every spoken line, a new one, or the owner's own recording. */
export function VoicePanel() {
  const { doc, files, addFiles, edit, select, playhead } = useEditor()
  const t = useTranslations('video.audioPanel')
  const lines = doc.audio.filter((item) => item.role === 'voice').toSorted((a, b) => a.startMs - b.startMs)
  return (
    <>
      {lines.length > 0 && (
        <Group title={t('lines')}>
          {lines.map((line, index) => <VoiceLine key={line.id} line={line} number={index + 1} {...{ addFiles, edit, files, select }} />)}
        </Group>
      )}
      <Group title={t('new')}>
        <SpeechForm label={t('make')} start={{ text: '', voice: VOICES[0].name, ratePct: 0 }} make={async (said) => {
          const atMs = Math.round(playhead.get())
          const { spoken, file } = await speak(said)
          addFiles([file])
          edit((now) => {
            const under = clipSpans(now).find((span) => atMs >= span.startMs && atMs < span.endMs)
            return insertVoice(now, spoken, { name: said.voice, text: said.text, ratePct: said.ratePct, clipId: under?.clip.id ?? null }, atMs).doc
          })
        }} clear />
      </Group>
      <Group title={t('record')}><Recorder {...{ addFiles, edit, playhead }} /></Group>
    </>
  )
}

function VoiceLine({ line, number, files, addFiles, edit, select }: { line: AudioItem; number: number } & Pick<VoicePart, 'files' | 'addFiles' | 'edit' | 'select'>) {
  const t = useTranslations('video.audioPanel')
  const { voice } = line
  return (
    <div className="space-y-2 rounded-lg border border-hairline p-3">
      <button type="button" onClick={() => select(line.id)} className={cx('text-xs font-semibold text-accent-deep underline', FOCUS)}>{number}. {clock(line.startMs, true)}</button>
      {/* A line spoken again, or undone, starts the form anew. */}
      <SpeechForm key={line.assetId} label={t('again')} start={{ text: voice?.text ?? '', say: voice?.say, voice: VOICES.find((one) => one.name === voice?.name)?.name ?? VOICES[0].name, ratePct: voice?.ratePct ?? 0 }} make={async (said) => {
        const { spoken, file } = await speak(said)
        addFiles([file])
        const lengths = Object.fromEntries(Object.values(files).map((one) => [one.id, one.durationMs]))
        edit((now) => replaceVoice(now, line.id, spoken, { text: said.text, ...withSay(said), name: said.voice, ratePct: said.ratePct }, lengths))
      }} />
    </div>
  )
}

function SpeechForm({ label, start, make, clear }: { label: string; start: Said; make: (said: Said) => Promise<void>; clear?: boolean }) {
  const t = useTranslations('video')
  const id = useId()
  const [said, setSaid] = useState(start)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const changed = said.text.trim() !== start.text || said.voice !== start.voice || said.ratePct !== start.ratePct
  const submit = async () => {
    setBusy(true)
    setError(null)
    try {
      const text = said.text.trim()
      await make({ ...said, text, say: text === start.text ? start.say : undefined })
      if (clear) setSaid((before) => ({ ...before, text: '' }))
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs text-ink-muted">{t('audioPanel.text')}</label>
      <textarea id={id} rows={3} maxLength={VOICE_TEXT_MAX} value={said.text} onChange={(event) => setSaid({ ...said, text: event.target.value })} className={cx(FIELD, 'py-2')} />
      <Select label={t('audioPanel.voice')} value={said.voice} options={VOICES.map((voice) => [voice.name, voice.label] as const)} onChange={(voice) => setSaid({ ...said, voice })} />
      <Slider label={t('audioPanel.rate')} min={-50} max={50} step={5} value={said.ratePct} show={`${said.ratePct > 0 ? '+' : ''}${said.ratePct}%`} onChange={(ratePct) => setSaid({ ...said, ratePct })} />
      {!clear && changed && !busy && <p className="text-xs text-amber-800">{t('audioPanel.changed')}</p>}
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      <button type="button" disabled={busy || !said.text.trim()} onClick={submit} className={cx(clear || !changed ? SECONDARY : PRIMARY, 'w-full')}>{busy ? t('audioPanel.making') : label}</button>
    </div>
  )
}

const RECORD_MAX_MS = 90_000
function Recorder({ addFiles, edit, playhead }: Pick<VoicePart, 'addFiles' | 'edit' | 'playhead'>) {
  const t = useTranslations('video')
  const [state, setState] = useState<'idle' | 'recording' | 'saving'>('idle')
  const [ms, setMs] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)

  useEffect(() => {
    if (state !== 'recording') return
    const from = Date.now()
    const timer = setInterval(() => {
      setMs(Date.now() - from)
      if (Date.now() - from >= RECORD_MAX_MS) recorder.current?.stop()
    }, 200)
    return () => clearInterval(timer)
  }, [state])
  // Leaving the editor gives the microphone back.
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((track) => track.stop()), [])

  const save = async (blob: Blob, atMs: number) => {
    setState('saving')
    try {
      // The type without its codecs, which is what Storage was asked for.
      const file = await followMedia(await uploadVideoFile(new File([blob], t('audioPanel.recordName'), { type: blob.type.split(';')[0] || 'audio/webm' }), { recorded: true }))
      addFiles([file])
      edit((now) => insertAudio(now, 'voice', { assetId: file.id, durationMs: file.durationMs }, atMs).doc)
    } catch (cause) {
      setProblem(t(`errors.${errorCode(cause)}`))
    } finally {
      setState('idle')
    }
  }
  const start = async () => {
    setProblem(null)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      return setProblem(t('audioPanel.micDenied'))
    }
    const atMs = Math.round(playhead.get())
    const parts: Blob[] = []
    const made = new MediaRecorder(stream)
    made.ondataavailable = (event) => { if (event.data.size) parts.push(event.data) }
    made.onstop = () => {
      stream.getTracks().forEach((track) => track.stop())
      void save(new Blob(parts, { type: made.mimeType }), atMs)
    }
    recorder.current = made
    made.start()
    setMs(0)
    setState('recording')
  }
  return (
    <>
      <button type="button" disabled={state === 'saving'} className={cx(SECONDARY, 'w-full', state === 'recording' && 'border-red-300 text-red-700')} onClick={() => state === 'recording' ? recorder.current?.stop() : void start()}>
        {state === 'recording' ? <><Square size={16} aria-hidden="true" />{t('audioPanel.stop', { time: clock(ms) })}</> : <><Mic size={16} aria-hidden="true" />{t(state === 'saving' ? 'media.preparing' : 'audioPanel.record')}</>}
      </button>
      {problem && <p role="alert" className={ALERT}>{problem}</p>}
      <p className="text-xs text-ink-muted">{t('audioPanel.recordHint')}</p>
    </>
  )
}
