'use client'

import { Mic, Square } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import type { Locale } from '@/i18n/locale-config'
import { errorCode, followJob, followMedia, uploadVideoFile, videoApi } from '@/lib/video/client'
import { captionLines, insertAudio, insertVoice, replaceVoice, rewriteLine, type SpokenPart } from '@/lib/video/compose'
import { newText } from '@/lib/video/defaults'
import type { AudioItem, VideoDoc } from '@/lib/video/doc'
import { clipSpans } from '@/lib/video/engine'
import { VOICE_TEXT_MAX, VOICES, type VideoErrorCode, type VideoMedia, type VoiceName } from '@/lib/video/options'
import { CAPTION_PRESETS, TEXT_PRESETS, textFromPreset } from '@/lib/video/presets'
import { ALERT, clock, Color, cx, FIELD, FOCUS, Group, percent, PRIMARY, SECONDARY, Select, Slider, Switch } from './controls'
import type { Edit } from './use-project'
import type { Playhead } from './use-player'

export function TextPanel({ playhead, edit, select, locale }: { playhead: Playhead; edit: Edit; select: (id: string) => void; locale: Locale }) {
  const t = useTranslations('video')
  return (
    <Group title={t('textPanel.presets')}>
      <div className="grid grid-cols-2 gap-2">
        {TEXT_PRESETS.map((preset) => {
          const { style } = preset
          return (
            <button key={preset.id} type="button" className={cx('overflow-hidden rounded-lg border border-hairline text-left hover:border-zinc-400', FOCUS)}
              onClick={() => {
                const { y, ...look } = textFromPreset(preset)
                const item = newText(preset.sample, Math.round(playhead.get()), undefined, { ...look, transform: { x: 0.5, y, scale: 1, rotation: 0, opacity: 1 } })
                edit((doc) => ({ ...doc, texts: [...doc.texts, item] }))
                select(item.id)
              }}>
              <span aria-hidden="true" className="flex h-16 items-center justify-center bg-zinc-800 px-2 text-center text-base leading-tight"
                style={{ color: style.color, fontWeight: style.weight, textTransform: style.uppercase ? 'uppercase' : undefined }}>
                <span className="rounded px-1" style={{ backgroundColor: style.box?.color }}>{preset.sample}</span>
              </span>
              <span className="block px-2 py-1.5 text-xs font-medium text-ink">{locale === 'en' ? preset.en : preset.name}</span>
            </button>
          )
        })}
      </div>
    </Group>
  )
}

export function CaptionPanel({ doc, edit, seek, locale }: { doc: VideoDoc; edit: Edit; seek: (ms: number) => void; locale: Locale }) {
  const t = useTranslations('video.captionPanel')
  const { captions } = doc
  const set = (change: Partial<typeof captions>, name: string) => edit((now) => ({ ...now, captions: { ...now.captions, ...change } }), `captions:${name}`)
  const lines = captionLines(doc)
  return (
    <>
      <Group title={t('style')}>
        <Switch label={t('on')} on={captions.on} onChange={(on) => set({ on }, 'on')} />
        <div className="grid grid-cols-2 gap-2">
          {CAPTION_PRESETS.map((preset) => (
            <button key={preset.id} type="button" aria-pressed={captions.preset === preset.id} onClick={() => edit((now) => ({ ...now, captions: { ...now.captions, ...preset.look } }))}
              className={cx(SECONDARY, 'px-2', captions.preset === preset.id && 'border-accent bg-accent-soft text-accent-deep')}>{locale === 'en' ? preset.en : preset.name}</button>
          ))}
        </div>
        <Slider label={t('height')} min={0.1} max={0.9} step={0.01} value={captions.y} show={percent(captions.y)} onChange={(y) => set({ y }, 'y')} />
        <Slider label={t('size')} min={0.03} max={0.15} step={0.005} value={captions.style.size} show={String(Math.round(captions.style.size * 1080))} onChange={(size) => set({ style: { ...captions.style, size } }, 'size')} />
        <Slider label={t('perView')} min={1} max={8} value={captions.wordsPerView} onChange={(wordsPerView) => set({ wordsPerView }, 'perView')} />
        <Color label={t('color')} value={captions.style.color} onChange={(color) => set({ style: { ...captions.style, color } }, 'color')} />
        <Color label={t('highlight')} value={captions.highlight} onChange={(highlight) => set({ highlight }, 'highlight')} />
      </Group>
      <Group title={t('words')}>
        {!lines.length && <p className="text-sm text-ink-muted">{t('empty')}</p>}
        {lines.map((line) => {
          const text = line.words.map((word) => word.text).join(' ')
          return (
            <div key={`${line.startMs}:${text}`} className="flex items-center gap-2">
              <span aria-hidden="true" className="w-9 shrink-0 text-xs text-ink-muted tabular-nums">{clock(line.startMs)}</span>
              <input defaultValue={text} maxLength={300} aria-label={t('line', { time: clock(line.startMs, true) })} className={cx(FIELD, 'h-9')} onFocus={() => seek(line.startMs)}
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                onBlur={(event) => { const written = event.target.value; if (written.trim() !== text) edit((now) => rewriteLine(now, line.words, written)) }} />
            </div>
          )
        })}
      </Group>
    </>
  )
}

/** `say`: the line's own reading, as long as its words stay the same (see spoken.ts). */
interface Said { text: string; say?: string; voice: VoiceName; ratePct: number }
const withSay = ({ say }: Said) => say ? { say } : {}
/** Has a line spoken; the file is ready to play when this returns. */
async function speak(said: Said): Promise<{ spoken: SpokenPart; file: VideoMedia }> {
  const { jobId } = await videoApi<{ jobId: string }>('voice', { method: 'POST', body: { ...said, text: said.say ?? said.text } })
  const spoken = (await followJob(jobId)).result as SpokenPart
  return { spoken, file: await followMedia(spoken.assetId) }
}

interface AudioPanelProps { doc: VideoDoc; files: Readonly<Record<string, VideoMedia>>; addFiles: (files: VideoMedia[]) => void; edit: Edit; select: (id: string) => void; playhead: Playhead }

export function AudioPanel({ doc, files, addFiles, edit, select, playhead }: AudioPanelProps) {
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
      <p className="px-4 py-4 text-sm text-ink-muted">{t('music')}</p>
    </>
  )
}

function VoiceLine({ line, number, files, addFiles, edit, select }: { line: AudioItem; number: number } & Pick<AudioPanelProps, 'files' | 'addFiles' | 'edit' | 'select'>) {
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
function Recorder({ addFiles, edit, playhead }: Pick<AudioPanelProps, 'addFiles' | 'edit' | 'playhead'>) {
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
