'use client'

import { LoaderCircle, Sparkles, Undo2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState } from 'react'
import { showUpgradeDialog } from '@/components/upgrade-dialog'
import { CAPTION_MAX_LENGTH } from '@/lib/caption'
import { errorCode, videoApi } from '@/lib/video/client'
import type { CaptionTask, VideoErrorCode } from '@/lib/video/options'
import { cx, FIELD, FOCUS } from './controls'
import { useEditor } from './editor-context'

const GIVE_UP_MS = 60_000

interface CaptionFieldProps {
  caption: string
  setCaption: (caption: string) => void
  /** What the next AI caption costs, see PostPlan. */
  cost: number | null
  setCost: (cost: number | null) => void
  /** With the credit lines that go along. */
  length: number
  errors: string[]
  busy: boolean
  setBusy: (busy: boolean) => void
  /** Whether an empty box may fill itself: not for a video that can't be scheduled yet. */
  auto: boolean
}

/** The caption, with AI beside it: written from the video when there is none yet, and then polished or corrected. The owner keeps the last word. */
export function CaptionField({ caption, setCaption, cost, setCost, length, errors, busy, setBusy, auto }: CaptionFieldProps) {
  const { project, locale, flush } = useEditor()
  const t = useTranslations('video')
  const h = useTranslations('video.halaman.schedule')
  const router = useRouter()
  const id = useId()
  const saved = useRef(caption)
  const [before, setBefore] = useState<string | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)

  const keep = (value: string) => {
    if (value === saved.current) return
    const last = saved.current
    saved.current = value
    videoApi(`projects/${project.id}`, { method: 'PATCH', body: { caption: value } }).catch((cause: unknown) => { saved.current = last; setError(errorCode(cause)) })
  }
  const put = (value: string) => { setCaption(value); keep(value) }

  const ask = async (task: CaptionTask) => {
    setBusy(true)
    setError(null)
    try {
      // The caption is written from the saved video; one that can't be saved right now still has an older version.
      await flush()
      const answer = await videoApi<{ caption: string; captionCost: number | null }>(`projects/${project.id}/caption`, { method: 'POST', body: { task, caption }, signal: AbortSignal.timeout(GIVE_UP_MS) })
      setBefore(caption.trim() ? caption : null)
      put(answer.caption)
      setCost(answer.captionCost)
    } catch (cause) {
      const code = errorCode(cause)
      setError(code)
      if (code === 'trial') void showUpgradeDialog(router.push)
    } finally {
      setBusy(false)
    }
  }

  // The first one costs nothing, so it is there by itself. Only for an empty box, never over the owner's words.
  const started = useRef(false)
  useEffect(() => {
    if (!auto || started.current || cost !== 0 || caption.trim()) return
    started.current = true
    void ask('write')
  })

  const price = cost === null ? h('aiTrial') : cost ? h('aiCost', { cost }) : h('aiFree')
  const chip = cx('inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-hairline bg-white px-3 text-sm font-medium text-ink hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50 max-lg:min-h-11', FOCUS)
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <label htmlFor={`${id}-caption`} className="text-sm font-semibold">{t('finish.caption')}</label>
        <span id={`${id}-count`} className={cx('text-xs tabular-nums', errors.length ? 'font-semibold text-red-700' : 'text-ink-muted')}>{h('count', { count: length.toLocaleString(locale), max: CAPTION_MAX_LENGTH.toLocaleString(locale) })}</span>
      </div>
      <div className="relative">
        <textarea id={`${id}-caption`} rows={6} value={caption} readOnly={busy} aria-busy={busy || undefined} aria-invalid={errors.length > 0 || undefined} aria-describedby={`${id}-count`}
          onChange={(event) => setCaption(event.target.value)} onBlur={() => keep(caption)} className={cx(FIELD, 'py-2 max-lg:text-base', busy && 'text-ink-muted')} />
        {busy && !caption && <span aria-hidden="true" className="absolute inset-x-3 top-3 space-y-2">{['w-11/12', 'w-4/5', 'w-2/3'].map((width) => <span key={width} className={cx('block h-3 animate-pulse rounded bg-accent/15 motion-reduce:animate-none', width)} />)}</span>}
      </div>
      {errors.map((line) => <p key={line} role="alert" className="mt-1 text-xs text-red-700">{line}</p>)}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {busy ? <p role="status" className="inline-flex min-h-9 items-center gap-2 text-sm text-ink-muted max-lg:min-h-11"><LoaderCircle size={16} className="animate-spin text-accent-deep motion-reduce:animate-none" aria-hidden="true" />{h('aiWorking')}</p> : (
          <>
            {caption.trim() ? (
              <>
                <button type="button" className={chip} onClick={() => void ask('polish')}><Sparkles size={15} className="text-accent-deep" aria-hidden="true" />{h('aiPolish')}</button>
                <button type="button" className={chip} onClick={() => void ask('correct')}>{h('aiCorrect')}</button>
                <button type="button" className={chip} onClick={() => void ask('write')}>{h('aiAgain')}</button>
              </>
            ) : <button type="button" className={chip} onClick={() => void ask('write')}><Sparkles size={15} className="text-accent-deep" aria-hidden="true" />{h('aiWrite')}</button>}
            {before !== null && before !== caption && <button type="button" className={chip} onClick={() => { put(before); setBefore(null) }}><Undo2 size={15} aria-hidden="true" />{t('editor.undo')}</button>}
            <span className="text-xs text-ink-muted">{price}</span>
          </>
        )}
      </div>
      {error && <p role="alert" className="mt-1 text-xs text-red-700">{error === 'trial' || error === 'quota' ? t(`errors.${error}`) : h('aiFailed')}</p>}
    </div>
  )
}
