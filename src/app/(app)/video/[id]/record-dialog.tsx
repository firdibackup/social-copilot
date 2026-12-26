'use client'

import { Mic, RotateCcw, Square, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { errorCode, followMedia, uploadVideoFile } from '@/lib/video/client'
import { ALERT, clock, cx, FOCUS, IconButton, PRIMARY, SECONDARY, Switch } from './controls'
import { useEditor } from './editor-context'

const RECORD_MAX_MS = 90_000

/** Records the owner's voice, lets them hear it, and puts it in the video (SPEK-UI 8.7). */
export function RecordDialog({ close }: { close: () => void }) {
  const t = useTranslations('video')
  const { voices, playhead, pause, say } = useEditor()
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  // Where it goes stays where the dialog was opened.
  const [atMs] = useState(() => Math.round(playhead.get()))
  const [line] = useState(() => voices.at(atMs))
  const [instead, setInstead] = useState(true)
  const [state, setState] = useState<'idle' | 'recording' | 'done' | 'saving'>('idle')
  const [ms, setMs] = useState(0)
  const [take, setTake] = useState<{ blob: Blob; url: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const recorder = useRef<MediaRecorder | null>(null)
  const open = useRef(true)

  const stopFirst = useRef(pause)
  useEffect(() => {
    open.current = true
    stopFirst.current()
    dialog.current?.showModal()
    // Closing gives the microphone back.
    return () => {
      open.current = false
      recorder.current?.stream.getTracks().forEach((track) => track.stop())
    }
  }, [])
  useEffect(() => () => { if (take) URL.revokeObjectURL(take.url) }, [take])
  useEffect(() => {
    if (state !== 'recording') return
    const from = Date.now()
    const timer = setInterval(() => {
      setMs(Date.now() - from)
      if (Date.now() - from >= RECORD_MAX_MS) recorder.current?.stop()
    }, 200)
    return () => clearInterval(timer)
  }, [state])

  const start = async () => {
    setProblem(null)
    setTake(null)
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      return setProblem(t('audioPanel.micDenied'))
    }
    const free = () => stream.getTracks().forEach((track) => track.stop())
    if (!open.current) return free()
    const parts: Blob[] = []
    const made = new MediaRecorder(stream)
    made.ondataavailable = (event) => { if (event.data.size) parts.push(event.data) }
    made.onstop = () => {
      free()
      if (!open.current) return
      const blob = new Blob(parts, { type: made.mimeType })
      setTake({ blob, url: URL.createObjectURL(blob) })
      setState('done')
    }
    recorder.current = made
    made.start()
    setMs(0)
    setState('recording')
  }
  const use = async () => {
    if (!take) return
    setState('saving')
    setProblem(null)
    try {
      // The type without its codecs, which is what Storage was asked for.
      const file = await followMedia(await uploadVideoFile(new File([take.blob], t('audioPanel.recordName'), { type: take.blob.type.split(';')[0] || 'audio/webm' }), { recorded: true }))
      voices.putOwn(file, line && instead ? { id: line.id } : { atMs })
      say(t('audioPanel.recorded'))
      dialog.current?.close()
    } catch (cause) {
      setProblem(t(`errors.${errorCode(cause)}`))
      setState('done')
    }
  }

  const recording = state === 'recording'
  return (
    <dialog ref={dialog} aria-labelledby={`${id}-title`} onClose={close} onCancel={(event) => { if (state === 'saving') event.preventDefault() }}
      className="m-auto w-[min(100vw-2rem,30rem)] rounded-2xl bg-white p-0 text-ink shadow-xl backdrop:bg-black/40">
      <div className="flex items-center justify-between border-b border-hairline px-5 py-3">
        <h2 id={`${id}-title`} className="text-base font-semibold">{t('audioPanel.recordTitle')}</h2>
        <IconButton icon={X} label={t('finish.close')} disabled={state === 'saving'} onClick={() => dialog.current?.close()} />
      </div>
      <div className="space-y-4 px-5 py-4">
        {line && (
          <figure>
            <figcaption className="mb-1.5 text-xs text-ink-muted">{t('audioPanel.sceneLine')}</figcaption>
            <blockquote className="rounded-xl bg-zinc-100 px-4 py-3.5 text-base">{line.text}</blockquote>
          </figure>
        )}
        <div className="flex flex-col items-center gap-3 py-2">
          <button type="button" disabled={state === 'done' || state === 'saving'} aria-label={t(recording ? 'audioPanel.recordStop' : 'audioPanel.recordStart')} onClick={() => recording ? recorder.current?.stop() : void start()}
            className={cx('flex size-18 items-center justify-center rounded-full text-white disabled:bg-zinc-200 disabled:text-zinc-500', recording ? 'bg-red-600 hover:bg-red-700' : 'bg-accent hover:bg-accent-deep', FOCUS)}>
            {recording ? <Square size={26} aria-hidden="true" /> : <Mic size={28} aria-hidden="true" />}
          </button>
          {/* The seconds aren't read out one by one. */}
          <p role={recording ? 'timer' : 'status'} className="text-sm text-ink-muted tabular-nums">{state === 'idle' ? t('audioPanel.recordHow') : t(recording ? 'audioPanel.recordingAt' : 'audioPanel.recordedAt', { time: clock(ms) })}</p>
          {take && <audio src={take.url} controls className="w-full" />}
        </div>
        {line && <Switch label={t('audioPanel.instead')} on={instead} onChange={setInstead} />}
        {problem && <p role="alert" className={ALERT}>{problem}</p>}
      </div>
      <div className="flex justify-end gap-2 border-t border-hairline px-5 py-3">
        <button type="button" disabled={state !== 'done'} className={SECONDARY} onClick={() => { setTake(null); setMs(0); setState('idle') }}><RotateCcw size={16} aria-hidden="true" />{t('audioPanel.recordAgain')}</button>
        <button type="button" disabled={state !== 'done'} className={PRIMARY} onClick={() => void use()}>{t(state === 'saving' ? 'media.preparing' : 'audioPanel.recordUse')}</button>
      </div>
    </dialog>
  )
}
