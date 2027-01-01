'use client'

import { ArrowLeft, Clapperboard, LoaderCircle, PenLine } from 'lucide-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { errorCode, followJob, videoApi } from '@/lib/video/client'
import { FINAL_ERRORS, type VideoErrorCode, type VideoJob } from '@/lib/video/options'
import { newLines, REEL_LENGTH_NAMES, REEL_LENGTHS, SCRIPT_MAX, scriptLines, scriptProblem, spokenSeconds, spokenWords, type ReelDraft, type ReelLength, type ScriptTurn } from '@/lib/video/reel-text'
import { ALERT, cx, FIELD, FOCUS, PRIMARY, ProgressBar, SECONDARY } from './controls'
import { ScriptChat } from './script-chat'

const SAVE_AFTER_MS = 800
/** The box of the script and the copy behind it, which must wrap at the same words. */
const SCRIPT_BOX = 'col-start-1 row-start-1 min-h-72 min-w-0 w-full rounded-lg border px-3.5 py-3 text-base leading-7 break-words whitespace-pre-wrap'

interface Props { projectId: string; title: string; reload: () => Promise<void> }

/** The script of a reel before there is a video: written, read, changed, and approved. */
export function ScriptScreen({ job: first, draft, projectId, title, reload }: Props & { job: VideoJob | null; draft: ReelDraft | null }) {
  const t = useTranslations('video')
  const s = useTranslations('video.naskah')
  const [job, setJob] = useState(first)
  const [error, setError] = useState<VideoErrorCode | null>(first?.status === 'failed' ? first.error ?? 'server' : first?.status === 'cancelled' ? 'cancelled' : null)
  const [attempt, setAttempt] = useState(0)
  const [cancelling, setCancelling] = useState(false)
  const id = first && (first.status === 'pending' || first.status === 'running') ? first.id : null
  const over = job?.status === 'failed' || job?.status === 'cancelled'
  const following = id !== null && error === null

  useEffect(() => {
    if (!following) return
    const leave = new AbortController()
    followJob(id, setJob, leave.signal).then(reload).catch((cause: unknown) => {
      if (leave.signal.aborted) return
      setCancelling(false)
      setError(errorCode(cause))
    })
    return () => leave.abort()
  }, [following, attempt, id, reload])

  const cancel = () => {
    setCancelling(true)
    videoApi(`jobs/${id}`, { method: 'DELETE' }).catch((cause: unknown) => { setCancelling(false); setError(errorCode(cause)) })
  }

  const stopped = error === 'cancelled' ? s('cancelled') : error && t(`errors.${error}`)
  const lost = id !== null && error !== null && !over
  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6">
      <div className={cx('mx-auto w-full space-y-5 rounded-2xl border border-hairline bg-white p-5 sm:p-6', draft && !following && !lost ? 'max-w-2xl lg:max-w-6xl' : 'max-w-2xl')}>
        <Link href="/video" className={cx('inline-flex min-h-11 items-center gap-1.5 text-sm text-ink-muted hover:text-ink', FOCUS)}><ArrowLeft size={16} aria-hidden="true" />{t('editor.back')}</Link>
        <div>
          <h1 className="text-xl font-semibold text-ink">{following ? s('writing') : lost ? t('halaman.process.lost') : draft ? s('title') : s('failed')}</h1>
          <p className="mt-1 text-sm break-words text-ink-muted">{title}</p>
        </div>
        {following ? (
          <>
            <div className="flex items-center gap-3">
              <ProgressBar label={s('writing')} percent={job?.progress ?? 0} />
              <span role="status" className="shrink-0 text-sm font-medium text-ink">{t(`steps.${job?.step || 'waiting'}`)}</span>
            </div>
            <p className="text-sm text-ink-muted">{s('wait')}</p>
            <button type="button" disabled={cancelling} className={cx(SECONDARY, 'h-11')} onClick={cancel}>{cancelling ? t('halaman.process.cancelling') : s('cancel')}</button>
          </>
        ) : lost ? (
          <>
            <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{stopped} {s('lost')}</p>
            <button type="button" className={cx(PRIMARY, 'h-11')} onClick={() => { setError(null); setAttempt((before) => before + 1) }}>{t('halaman.process.look')}</button>
          </>
        ) : (
          <>
            {stopped && <p role="alert" className={error === 'cancelled' ? 'rounded-lg border border-hairline bg-zinc-100 px-3 py-2 text-sm text-ink' : ALERT}>{stopped}{draft && ` ${s('before')}`}</p>}
            {draft ? <Draft draft={draft} projectId={projectId} reload={reload} />
              : error && FINAL_ERRORS.includes(error) ? <Link href="/boost" className={cx(PRIMARY, 'h-11')}>{t('halaman.process.toBoost')}</Link>
                : <Again projectId={projectId} length="ringkas" reload={reload} />}
          </>
        )}
      </div>
    </div>
  )
}

/** The text itself. Every change is kept a moment after it is typed, and what stands here when it is approved is what gets read out. */
function Draft({ draft, projectId, reload }: Omit<Props, 'title'> & { draft: ReelDraft }) {
  const t = useTranslations('video')
  const s = useTranslations('video.naskah')
  const [text, setText] = useState(draft.text)
  const [saving, setSaving] = useState<'saving' | 'saved' | 'unsaved' | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const [turns, setTurns] = useState<ScriptTurn[]>(draft.chat ?? [])
  const [working, setWorking] = useState(false)
  // What Mimo just wrote anew, marked until the next message.
  const [marked, setMarked] = useState<Set<string>>(new Set())
  const kept = useRef(draft.text)
  const busy = starting || working

  // One after another: an older text that arrives late would undo a newer one.
  const queue = useRef(Promise.resolve())
  const save = (next: string) => (queue.current = queue.current.then(() => store(next)))
  const store = async (next: string) => {
    if (next === kept.current || !next.trim()) return
    setSaving('saving')
    try {
      await videoApi(`projects/${projectId}/script`, { method: 'PUT', body: { text: next }, keepalive: true })
      kept.current = next
      setSaving('saved')
    } catch {
      setSaving('unsaved')
    }
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const write = (next: string) => {
    setText(next)
    setSaving(null)
    setError(null)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void save(next), SAVE_AFTER_MS)
  }
  const keepNow = () => {
    clearTimeout(timer.current)
    return save(text)
  }
  const answered = (answer: { text: string; chat: ScriptTurn[] }) => {
    kept.current = answer.text
    setMarked(newLines(text, answer.text))
    setText(answer.text)
    setTurns(answer.chat)
    setSaving('saved')
  }
  const show = () => field.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  const approve = async () => {
    clearTimeout(timer.current)
    setStarting(true)
    setError(null)
    try {
      await videoApi(`projects/${projectId}/script/approve`, { method: 'POST', body: { text } })
      await reload()
    } catch (cause) {
      setError(errorCode(cause))
      setStarting(false)
    }
  }

  const said = scriptLines(text).map((line) => line.text).join(' ')
  const problem = scriptProblem(text)
  const [from, to] = REEL_LENGTHS[draft.length].seconds
  const paying = error === 'quota' || error === 'trial'
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:grid-rows-[auto_1fr] lg:gap-x-8">
      <div className="min-w-0 space-y-5">
        {draft.thin && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{s('thin')}</p>}
        <div>
          <label htmlFor="naskah" className="text-sm font-semibold text-ink">{s('label')}</label>
          <p id="naskah-info" className="mt-0.5 text-sm text-ink-muted">{s('intro')} {s('how')}</p>
          <div className="mt-2 grid">
            {/* The same words in the same place, unseen: they give the box its height and carry the marks. */}
            <div aria-hidden="true" className={cx(SCRIPT_BOX, 'border-transparent bg-white text-transparent')}>
              {text.split('\n').map((line, at) => <span key={at}><span className={marked.has(line) ? 'rounded-sm bg-accent-soft box-decoration-clone' : undefined}>{line}</span>{'\n'}</span>)}
            </div>
            <textarea id="naskah" ref={field} aria-describedby="naskah-info naskah-ukuran" aria-busy={working} value={text} maxLength={SCRIPT_MAX} readOnly={busy} onChange={(event) => write(event.target.value)} onBlur={() => void keepNow()}
              className={cx(SCRIPT_BOX, FOCUS, 'scroll-mt-4 resize-none overflow-hidden border-hairline bg-transparent text-ink', working && 'opacity-60')} />
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
            <p id="naskah-ukuran" className="text-ink">
              <span className="font-semibold tabular-nums">{s('estimate', { seconds: spokenSeconds(said), words: spokenWords(said) })}</span>
              <span className="text-ink-muted"> · {s('target', { name: s(`lengths.${draft.length}`), from, to })}</span>
            </p>
            <p role="status" className={saving === 'unsaved' ? 'text-red-800' : 'text-ink-muted'}>{saving && s(saving)}</p>
          </div>
          {problem && <p role="status" className="mt-1 text-sm text-red-800">{t(`errors.${problem}`)}</p>}
        </div>
      </div>
      <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <ScriptChat projectId={projectId} text={text} turns={turns} disabled={starting} working={working} setWorking={setWorking} settle={keepNow} answered={answered} put={write} show={show} />
      </div>
      <div className="min-w-0 space-y-5">
        {error && <div role="alert" className={ALERT}>{t(`errors.${error}`)}{paying && <> <Link href="/langganan" className="font-semibold underline">{t('halaman.process.options')}</Link></>}</div>}
        <div>
          <button type="button" disabled={busy || problem !== null} className={cx(PRIMARY, 'h-11 w-full sm:w-auto')} onClick={() => void approve()}>
            {starting ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Clapperboard size={16} aria-hidden="true" />}{s(starting ? 'approving' : 'approve')}
          </button>
          <p className="mt-2 text-sm text-ink-muted">{s('cost')}</p>
        </div>
        <div className="border-t border-hairline pt-4">
          <h2 className="mb-2 text-sm font-semibold text-ink">{s('againTitle')}</h2>
          <Again projectId={projectId} length={draft.length} reload={reload} replaces blocked={busy} before={() => clearTimeout(timer.current)} />
        </div>
      </div>
    </div>
  )
}

/** Another script, at the length chosen here. */
function Again({ projectId, length: first, reload, replaces, blocked, before }: Omit<Props, 'title'> & { length: ReelLength; replaces?: boolean; blocked?: boolean; before?: () => void }) {
  const t = useTranslations('video')
  const s = useTranslations('video.naskah')
  const [length, setLength] = useState(first)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const start = async () => {
    if (replaces && !window.confirm(s('confirm'))) return
    before?.()
    setBusy(true)
    setError(null)
    try {
      await videoApi(`projects/${projectId}/script`, { method: 'POST', body: { length } })
      await reload()
    } catch (cause) {
      setError(errorCode(cause))
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <select aria-label={s('length')} value={length} disabled={busy || blocked} onChange={(event) => setLength(event.target.value as ReelLength)} className={cx(FIELD, 'h-11 w-auto min-w-52 px-3')}>
          {REEL_LENGTH_NAMES.map((name) => <option key={name} value={name}>{s('target', { name: s(`lengths.${name}`), from: REEL_LENGTHS[name].seconds[0], to: REEL_LENGTHS[name].seconds[1] })}</option>)}
        </select>
        <button type="button" disabled={busy || blocked} className={cx(replaces ? SECONDARY : PRIMARY, 'h-11')} onClick={() => void start()}>
          {busy ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <PenLine size={16} aria-hidden="true" />}{s('again')}
        </button>
      </div>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
    </div>
  )
}
