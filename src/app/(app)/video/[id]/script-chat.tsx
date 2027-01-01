'use client'

import { ArrowUp, ArrowUpToLine, Redo2, Undo2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { MimoMascot } from '@/components/mimo-mascot'
import { MIMO_SENT_EVENT } from '@/lib/mascot-expression'
import { errorCode, videoApi } from '@/lib/video/client'
import type { VideoErrorCode } from '@/lib/video/options'
import { CHAT_MESSAGE_MAX, newLines, type ScriptTurn } from '@/lib/video/reel-text'
import { ALERT, cx, FOCUS } from './controls'

const IDEAS = ['stiff', 'odd', 'relaxed', 'opening', 'shorter', 'plain'] as const
const ACTION = cx('inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-hairline bg-white px-2.5 text-xs font-medium text-ink hover:bg-zinc-100 disabled:opacity-50', FOCUS)

interface Props {
  projectId: string
  /** The script as it stands on the screen. */
  text: string
  turns: ScriptTurn[]
  disabled: boolean
  /** True while Mimo works on the script, which nobody else may change then. */
  working: boolean
  setWorking: (working: boolean) => void
  /** Ends the autosave that may still be under way, so it can't land on Mimo's version. */
  settle: () => Promise<void>
  answered: (answer: { text: string; chat: ScriptTurn[] }) => void
  /** Puts one of the two versions of the last change back. */
  put: (text: string) => void
  show: () => void
}

/** Saying what is wrong with the script, instead of rewriting it yourself. */
export function ScriptChat({ projectId, text, turns, disabled, working, setWorking, settle, answered, put, show }: Props) {
  const t = useTranslations('video')
  const c = useTranslations('video.naskah.chat')
  const [message, setMessage] = useState('')
  const [asked, setAsked] = useState<string | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [turns, asked, error])

  const send = async (words: string, typed: boolean) => {
    const wish = words.trim()
    if (!wish || working || disabled) return
    dispatchEvent(new Event(MIMO_SENT_EVENT))
    setWorking(true)
    setError(null)
    setAsked(wish)
    if (typed) setMessage('')
    try {
      await settle()
      answered(await videoApi<{ text: string; chat: ScriptTurn[] }>(`projects/${projectId}/script/chat`, { method: 'POST', body: { text, message: wish } }))
    } catch (cause) {
      setError(errorCode(cause))
      // Not answered: the words come back, so nobody types them twice.
      if (typed) setMessage((now) => now || wish)
    } finally {
      setAsked(null)
      setWorking(false)
      if (typed) field.current?.focus({ preventScroll: true })
    }
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (!event.repeat) void send(message, true)
  }

  return (
    <section aria-labelledby="obrolan-judul" className="flex min-h-0 flex-col rounded-xl border border-hairline bg-paper lg:sticky lg:top-0 lg:max-h-[max(28rem,calc(100dvh-17rem))]">
      <div className="border-b border-hairline px-4 py-3">
        <h2 id="obrolan-judul" className="text-sm font-semibold text-ink">{c('title')}</h2>
        <p className="mt-0.5 text-sm text-ink-muted">{c('free')}</p>
      </div>
      <div ref={list} role="log" aria-label={c('title')} className="max-h-[28rem] min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 lg:max-h-none">
        <Mimo><p>{c('hello')}</p></Mimo>
        {turns.map((turn, at) => turn.from === 'owner'
          ? <Owner key={at}>{turn.text}</Owner>
          : <Mimo key={at}><Answer turn={turn} text={text} disabled={disabled || working} put={put} show={show} /></Mimo>)}
        {asked && <Owner>{asked}</Owner>}
        {asked && <div className="flex items-center gap-3"><MimoMascot size={28} mood="thinking" className="shrink-0" /><p role="status" className="text-sm text-ink-muted">{c('thinking')}</p></div>}
        {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      </div>
      <div className="space-y-2.5 border-t border-hairline px-4 pt-3 pb-4">
        <ul aria-label={c('ideas')} className={cx('flex gap-1.5', turns.length ? '-mx-4 overflow-x-auto px-4 py-0.5 [scrollbar-width:none]' : 'flex-wrap')}>
          {IDEAS.map((idea) => (
            <li key={idea} className="shrink-0"><button type="button" disabled={disabled || working} onClick={() => void send(c(`idea.${idea}`), false)}
              className={cx('min-h-9 rounded-full border border-hairline bg-white px-3 text-xs font-medium text-ink hover:bg-zinc-100 disabled:opacity-50', FOCUS)}>{c(`idea.${idea}`)}</button></li>
          ))}
        </ul>
        <div className="flex items-end gap-2.5">
          <MimoMascot size={40} composer mood={working ? 'thinking' : 'idle'} className="mb-1 shrink-0" />
          <div className="flex min-w-0 flex-1 items-end gap-2 rounded-xl border border-hairline bg-white p-2 focus-within:border-zinc-400">
            <textarea ref={field} value={message} rows={2} maxLength={CHAT_MESSAGE_MAX} disabled={disabled} onChange={(event) => setMessage(event.target.value)} onKeyDown={onKeyDown}
              placeholder={c('placeholder')} aria-label={c('message')} data-mimo-field=""
              className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none border-0 bg-transparent px-1.5 py-1 text-base text-ink placeholder:text-ink-soft focus:outline-none sm:text-sm" />
            <button type="button" aria-label={c('send')} title={c('send')} disabled={disabled || working || !message.trim()} onClick={() => void send(message, true)}
              className={cx('grid size-10 shrink-0 place-items-center rounded-full bg-accent text-white hover:bg-accent-deep disabled:opacity-50', FOCUS)}><ArrowUp size={18} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
    </section>
  )
}

const Owner = ({ children }: { children: string }) => (
  <div className="flex justify-end"><p className="max-w-[85%] rounded-2xl rounded-br-md bg-zinc-200/70 px-3.5 py-2 text-sm break-words whitespace-pre-wrap text-ink">{children}</p></div>
)
const Mimo = ({ children }: { children: React.ReactNode }) => (
  <div className="flex gap-3">
    <MimoMascot size={28} still mood="smile" className="mt-0.5 shrink-0" />
    <div className="min-w-0 flex-1 space-y-2 text-sm leading-6 break-words whitespace-pre-wrap text-ink">{children}</div>
  </div>
)

/** What Mimo said. The latest change can be taken back and put in again; what was typed since is kept for that second click. */
function Answer({ turn: { text: words, change, unsure }, text, disabled, put, show }: { turn: ScriptTurn } & Pick<Props, 'text' | 'disabled' | 'put' | 'show'>) {
  const c = useTranslations('video.naskah.chat')
  const [latest, setLatest] = useState(change?.after)
  if (!change) return <p>{words}</p>
  const undone = text === change.before
  const count = newLines(change.before, change.after).size
  return (
    <>
      {words && <p>{words}</p>}
      {unsure && !undone && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{c('unsure', { facts: unsure.join(', ') })}</p>}
      <div className="flex flex-wrap items-center gap-2 whitespace-normal">
        <p role="status" className="text-xs text-ink-muted">{undone ? c('undone') : count ? c('changed', { count }) : c('removed')}</p>
        <button type="button" disabled={disabled} className={ACTION} onClick={() => { if (!undone) setLatest(text); put(undone ? latest ?? change.after : change.before) }}>
          {undone ? <Redo2 size={14} aria-hidden="true" /> : <Undo2 size={14} aria-hidden="true" />}{undone ? c('redo') : c('undo')}
        </button>
        <button type="button" className={cx(ACTION, 'lg:hidden')} onClick={show}><ArrowUpToLine size={14} aria-hidden="true" />{c('show')}</button>
      </div>
    </>
  )
}
