'use client'

import { ArrowLeft, Clapperboard, LoaderCircle, PenLine } from 'lucide-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { errorCode, followJob, videoApi } from '@/lib/video/client'
import { FINAL_ERRORS, type VideoErrorCode, type VideoJob } from '@/lib/video/options'
import { REEL_LENGTH_NAMES, REEL_LENGTHS, SCRIPT_MAX, scriptLines, scriptProblem, spokenSeconds, spokenWords, type ReelDraft, type ReelLength } from '@/lib/video/reel-text'
import { ALERT, cx, FIELD, FOCUS, PRIMARY, ProgressBar, SECONDARY } from './controls'

const SAVE_AFTER_MS = 800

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
    <div className="min-h-full overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto w-full max-w-2xl space-y-5 rounded-2xl border border-hairline bg-white p-5 sm:p-6">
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const kept = useRef(draft.text)

  const save = async (next: string) => {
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
    void save(text)
  }
  const approve = async () => {
    clearTimeout(timer.current)
    setBusy(true)
    setError(null)
    try {
      await videoApi(`projects/${projectId}/script/approve`, { method: 'POST', body: { text } })
      await reload()
    } catch (cause) {
      setError(errorCode(cause))
      setBusy(false)
    }
  }

  const said = scriptLines(text).map((line) => line.text).join(' ')
  const problem = scriptProblem(text)
  const [from, to] = REEL_LENGTHS[draft.length].seconds
  const paying = error === 'quota' || error === 'trial'
  return (
    <>
      {draft.thin && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{s('thin')}</p>}
      <div>
        <label htmlFor="naskah" className="text-sm font-semibold text-ink">{s('label')}</label>
        <p id="naskah-info" className="mt-0.5 text-sm text-ink-muted">{s('intro')} {s('how')}</p>
        <textarea id="naskah" aria-describedby="naskah-info naskah-ukuran" value={text} maxLength={SCRIPT_MAX} readOnly={busy} onChange={(event) => write(event.target.value)} onBlur={keepNow}
          className={cx(FIELD, 'mt-2 field-sizing-content min-h-72 resize-y px-3.5 py-3 text-base leading-7')} />
        <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm">
          <p id="naskah-ukuran" className="text-ink">
            <span className="font-semibold tabular-nums">{s('estimate', { seconds: spokenSeconds(said), words: spokenWords(said) })}</span>
            <span className="text-ink-muted"> · {s('target', { name: s(`lengths.${draft.length}`), from, to })}</span>
          </p>
          <p role="status" className={saving === 'unsaved' ? 'text-red-800' : 'text-ink-muted'}>{saving && s(saving)}</p>
        </div>
        {problem && <p role="status" className="mt-1 text-sm text-red-800">{t(`errors.${problem}`)}</p>}
      </div>
      {error && <div role="alert" className={ALERT}>{t(`errors.${error}`)}{paying && <> <Link href="/langganan" className="font-semibold underline">{t('halaman.process.options')}</Link></>}</div>}
      <div>
        <button type="button" disabled={busy || problem !== null} className={cx(PRIMARY, 'h-11 w-full sm:w-auto')} onClick={() => void approve()}>
          {busy ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Clapperboard size={16} aria-hidden="true" />}{s(busy ? 'approving' : 'approve')}
        </button>
        <p className="mt-2 text-sm text-ink-muted">{s('cost')}</p>
      </div>
      <div className="border-t border-hairline pt-4">
        <h2 className="mb-2 text-sm font-semibold text-ink">{s('againTitle')}</h2>
        <Again projectId={projectId} length={draft.length} reload={reload} replaces blocked={busy} before={() => clearTimeout(timer.current)} />
      </div>
    </>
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
