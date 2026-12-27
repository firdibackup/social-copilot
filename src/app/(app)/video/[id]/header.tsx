'use client'

import { ArrowLeft, CircleAlert, Redo2, Undo2 } from 'lucide-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useRef } from 'react'
import { errorCode, videoApi } from '@/lib/video/client'
import { cx, FOCUS, IconButton } from './controls'
import { useEditor } from './editor-context'
import { useModKey } from './shortcuts'

/** Back and undo on the left, the name in the middle, what is saved and the one main button on the right. */
export function Header() {
  const t = useTranslations('video.editor')
  const { undo, redo, canUndo, canRedo, locked } = useEditor()
  const mod = useModKey()
  return (
    <header className="grid h-14 shrink-0 grid-cols-[1fr_minmax(0,420px)_1fr] items-center gap-2 border-b border-hairline bg-white px-3 max-lg:grid-cols-[auto_minmax(0,1fr)_auto] max-sm:gap-1 max-sm:px-1.5">
      <div className="flex items-center gap-1">
        <Link href="/video" aria-label={t('back')} title={t('back')} className={cx('inline-flex size-9 items-center justify-center rounded-lg text-ink hover:bg-zinc-100 max-lg:size-11', FOCUS)}><ArrowLeft size={18} aria-hidden="true" /></Link>
        <span aria-hidden="true" className="mx-1 h-6 w-px bg-hairline max-sm:hidden" />
        <IconButton icon={Undo2} label={t('undo')} keys={`${mod}+Z`} disabled={!canUndo || locked} onClick={undo} className="max-lg:size-11" />
        <IconButton icon={Redo2} label={t('redo')} keys={`${mod}+Shift+Z`} disabled={!canRedo || locked} onClick={redo} className="max-lg:size-11 max-sm:hidden" />
      </div>
      {/* On a phone the name and what is saved share the middle. */}
      <div className="flex min-w-0 flex-col items-center max-sm:[&>input]:h-7 max-sm:[&>input]:px-1"><Title /><div className="flex max-w-full sm:hidden"><SaveLabel /></div></div>
      <div className="flex min-w-0 items-center justify-end gap-3"><div className="flex min-w-0 max-sm:hidden"><SaveLabel /></div><FinishButton /></div>
    </header>
  )
}

/** Edited in place: Enter or leaving it saves, Escape takes the old name back. */
export function Title() {
  const t = useTranslations('video')
  const { project: { id, title }, say, locked } = useEditor()
  const saved = useRef(title)
  return (
    <input defaultValue={title} maxLength={120} disabled={locked} aria-label={t('editor.name')} title={t('editor.name')}
      className={cx('h-9 w-full min-w-0 truncate rounded-lg border border-transparent bg-transparent px-3 text-center text-[15px] font-semibold text-ink hover:border-hairline', FOCUS)}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.currentTarget.value = saved.current
        if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
      }}
      onBlur={(event) => {
        const input = event.currentTarget
        const [before, next] = [saved.current, input.value.trim()]
        if (!next || next === before) { input.value = before; return }
        saved.current = next
        videoApi(`projects/${id}`, { method: 'PATCH', body: { title: next } }).catch((cause: unknown) => {
          saved.current = before
          input.value = before
          say(t(`errors.${errorCode(cause)}`), 'bad')
        })
      }} />
  )
}

export function SaveLabel() {
  const t = useTranslations('video.editor')
  const { save, flush } = useEditor()
  if (save.state === 'error') {
    return (
      <button type="button" onClick={() => void flush()} className={cx('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50', FOCUS)}>
        <CircleAlert size={14} aria-hidden="true" /><span role="alert">{t('saveRetry')}</span>
      </button>
    )
  }
  return <span role="status" className="truncate text-xs text-ink-muted">{t(save.state === 'conflict' ? 'readOnly' : save.state === 'dirty' ? 'unsaved' : save.state)}</span>
}

/** The same button in the same place, also while the file is being made. */
export function FinishButton() {
  const t = useTranslations('video.editor')
  const { render: { job, starting }, total, locked, openFinish } = useEditor()
  const shape = cx('relative inline-flex h-9 shrink-0 items-center justify-center overflow-hidden rounded-lg px-4 text-sm font-semibold tabular-nums max-lg:h-11 max-sm:px-3', FOCUS)
  if (job || starting) {
    const running = job?.status === 'running'
    return (
      <button type="button" onClick={openFinish} className={cx(shape, 'bg-accent-soft text-accent-deep')}>
        {running && <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-accent/20 transition-[width] motion-reduce:transition-none" style={{ width: `${job.progress}%` }} />}
        <span className="relative">{running ? t('making', { percent: job.progress }) : t('waiting')}</span>
      </button>
    )
  }
  return <button type="button" disabled={!total || locked} onClick={openFinish} className={cx(shape, 'bg-accent text-white hover:bg-accent-deep disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500')}><span className="max-sm:hidden">{t('finish')}</span><span className="sm:hidden">{t('done')}</span></button>
}
