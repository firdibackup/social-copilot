'use client'

import { ArrowLeft, CalendarClock, ChevronDown, CircleAlert, Download, Moon, Redo2, Sun, Undo2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useLayoutEffect, useRef, useState } from 'react'
import { errorCode, videoApi } from '@/lib/video/client'
import { cx, FOCUS, IconButton } from './controls'
import { useEditor } from './editor-context'
import { ACCEPT } from './media-panel'
import { useModKey, useShortcuts } from './shortcuts'
import { switchTheme, useTheme } from './theme'
import { ContextMenu, ShortcutsDialog } from './timeline-menu'

/** The menu and what is saved on the left, the name in the middle, the colours and what happens to the video on the right. */
export function Header() {
  const t = useTranslations('video.editor')
  const { undo, redo, canUndo, canRedo, locked } = useEditor()
  const mod = useModKey()
  return (
    <header className="grid h-12 shrink-0 grid-cols-[1fr_minmax(0,420px)_1fr] items-center gap-2 border-b border-hairline bg-white px-3 max-lg:h-14 max-lg:grid-cols-[auto_minmax(0,1fr)_auto] max-sm:gap-1 max-sm:px-1.5">
      <div className="flex min-w-0 items-center gap-1">
        <Link href="/video" aria-label={t('back')} title={t('back')} className={cx('inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-zinc-100 max-lg:size-11', FOCUS)}><ArrowLeft size={18} aria-hidden="true" /></Link>
        <Menu />
        <div className="ml-2 flex min-w-0 max-lg:hidden"><SaveLabel /></div>
        <IconButton icon={Undo2} label={t('undo')} keys={`${mod}+Z`} disabled={!canUndo || locked} onClick={undo} className="size-11 lg:hidden" />
        <IconButton icon={Redo2} label={t('redo')} keys={`${mod}+Shift+Z`} disabled={!canRedo || locked} onClick={redo} className="size-11 max-sm:hidden lg:hidden" />
      </div>
      {/* On a phone the name and what is saved share the middle. */}
      <div className="flex min-w-0 flex-col items-center max-sm:[&>input]:h-7 max-sm:[&>input]:px-1"><Title /><div className="flex max-w-full sm:hidden"><SaveLabel /></div></div>
      <div className="flex min-w-0 items-center justify-end gap-2">
        <div className="flex min-w-0 max-sm:hidden lg:hidden"><SaveLabel /></div>
        <div className="max-sm:hidden"><ThemeButton /></div>
        <FinishButtons />
      </div>
    </header>
  )
}

export function ThemeButton() {
  const t = useTranslations('video.editor')
  const dark = useTheme() === 'dark'
  return <IconButton icon={dark ? Sun : Moon} label={t(dark ? 'light' : 'dark')} onClick={switchTheme} className="max-lg:size-11" />
}

/** What the whole video can do, for a laptop. */
function Menu() {
  const t = useTranslations('video')
  const router = useRouter()
  const { library, openPanel, openFinish, total, locked, finishAt } = useEditor()
  const input = useRef<HTMLInputElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const [help, setHelp] = useState(false)
  useLayoutEffect(() => () => { setAt(null); setHelp(false) }, [])
  const mod = useModKey()
  const canImport = !library.full && !locked
  const pick = () => { if (canImport) { openPanel('media'); input.current?.click() } }
  useShortcuts({ 'mod+i': pick }, finishAt === null)
  return (
    <div className="max-lg:hidden">
      <input ref={input} type="file" multiple hidden accept={ACCEPT} onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) library.send(files, { from: 'media' }) }} />
      <button type="button" aria-haspopup="menu" aria-expanded={at !== null} className={cx('inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm font-medium text-ink hover:bg-zinc-100', FOCUS)}
        onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setAt({ x: box.left, y: box.bottom + 4 }) }}>{t('editor.menu')}<ChevronDown size={14} aria-hidden="true" /></button>
      {at && <ContextMenu {...at} label={t('editor.menu')} close={() => setAt(null)} entries={[
        { label: t('editor.import'), keys: `${mod} I`, disabled: !canImport, run: pick },
        { label: t('panels.cover'), keys: '', disabled: locked, run: () => openPanel('cover') },
        { label: t('editor.schedule'), keys: '', disabled: !total || locked, run: () => openFinish('schedule') },
        { label: t('editor.finish'), keys: `${mod} E`, disabled: !total || locked, run: () => openFinish('download') },
        { label: t('kanvas.shortcuts'), keys: '?', run: () => setHelp(true) },
        { label: t('editor.back'), keys: '', run: () => router.push('/video') },
      ]} />}
      {help && <ShortcutsDialog close={() => setHelp(false)} />}
    </div>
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

/** The way onto the schedule, and the file for whoever wants to keep it. While that file is being made, one button says how far it is. */
export function FinishButtons() {
  const t = useTranslations('video.editor')
  const { render: { job, starting }, total, locked, openFinish } = useEditor()
  const shape = cx('relative inline-flex h-9 shrink-0 items-center justify-center overflow-hidden rounded-lg px-4 text-sm font-semibold tabular-nums max-lg:h-11 max-sm:px-3', FOCUS)
  if (job || starting) {
    const running = job?.status === 'running'
    return (
      <button type="button" onClick={() => openFinish()} className={cx(shape, 'bg-accent-soft text-accent-deep')}>
        {running && <span aria-hidden="true" className="absolute inset-y-0 left-0 bg-accent/20 transition-[width] motion-reduce:transition-none" style={{ width: `${job.progress}%` }} />}
        <span className="relative">{running ? t('making', { percent: job.progress }) : t('waiting')}</span>
      </button>
    )
  }
  return (
    <>
      <button type="button" disabled={!total || locked} onClick={() => openFinish('download')} aria-label={t('finish')} title={t('finish')}
        className={cx('inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-hairline bg-white px-3.5 text-sm font-semibold text-ink hover:border-zinc-300 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:text-zinc-500 max-lg:size-11 max-lg:px-0', FOCUS)}><Download size={16} aria-hidden="true" /><span className="max-lg:hidden">{t('finish')}</span></button>
      <button type="button" disabled={!total || locked} onClick={() => openFinish('schedule')} className={cx(shape, 'gap-2 bg-accent text-white hover:bg-accent-deep disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500')}><CalendarClock size={16} className="max-sm:hidden" aria-hidden="true" />{t('schedule')}</button>
    </>
  )
}
