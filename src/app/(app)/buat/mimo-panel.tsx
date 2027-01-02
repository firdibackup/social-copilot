'use client'

import { ArrowUp, Check, ImageIcon, MessageCircle, Redo2, Undo2, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { GrowingTextarea, useAboveKeyboard } from '@/components/growing-textarea'
import { MimoMascot } from '@/components/mimo-mascot'
import { CHAT_MESSAGE_MAX, changedSlides, changeUndone, readChatTurns, sameSlides, swapSlides, type ChatAnswer, type ChatTarget, type ChatTurn, type SlideWish } from '@/lib/buat-chat-options'
import { MIMO_SENT_EVENT } from '@/lib/mascot-expression'
import type { ScriptSlide } from '@/lib/script-options'
import { AttachedImage, AttachImageButton, type ImageAttachment } from './image-attachment'
import { MimoSuggestions } from './mimo-suggestions'
import { slideCalled } from './photo-call'
import { usePhotoCall } from './use-photo-call'
import type { SlidePhotos } from './use-slide-photos'

const STORE = 'carousely:mimo:'
/** Only the last turns keep the versions behind Urungkan; the words stay longer. */
const WITH_VERSIONS = 6
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'
/** Left out while a phone's keyboard is open: the room goes to the text and its send button. */
const TYPING_HIDDEN = 'in-[[data-keyboard]]:hidden [@media(max-height:34rem)]:hidden'
const ACTION = `inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-hairline bg-white px-2.5 text-xs font-medium text-ink hover:bg-zinc-100 disabled:opacity-50 ${FOCUS}`

const noChanges = () => () => {}
const readStored = (key: string) => {
  try { return localStorage.getItem(key) } catch { return null }
}

function keepTurns(key: string, turns: ChatTurn[]) {
  const value = JSON.stringify(turns.slice(-20).map((turn, index, all) => (index < all.length - WITH_VERSIONS ? { from: turn.from, text: turn.text, ...(turn.picture && { picture: true }) } : turn)))
  try {
    localStorage.setItem(key, value)
  } catch {
    // Full: the chats of other carousels go first. Blocked: this one lasts as long as the page.
    try {
      for (const other of Object.keys(localStorage)) if (other.startsWith(STORE) && other !== key) localStorage.removeItem(other)
      localStorage.setItem(key, value)
    } catch { /* kept on the page only */ }
  }
}

export interface MimoChat {
  turns: ChatTurn[]
  message: string
  setMessage: (message: string) => void
  /** What was just asked, while Mimo works on it. */
  asked: string | null
  error: string | null
  send: (words: string) => Promise<void>
  /** Marks a proposed slide change as sent. */
  wishSent: (turn: number, wish: number) => void
  clearError: () => void
}

interface ChatSetup {
  /** What the chat is about, e.g. the post's id; the browser keeps one conversation for each. */
  about: string
  /** The carousel as it stands, sent along with the message. */
  context: () => Record<string, unknown>
  target?: ChatTarget | null
  /** The image beside the message, as a data URL: it goes along with every message while it is there. */
  picture?: string | null
  /** Puts Mimo's change on the page and returns what the turn keeps of it. */
  apply: (answer: ChatAnswer) => Pick<ChatTurn, 'slides' | 'caption' | 'wishes'>
  /** True when the refusal has its own dialog, e.g. a full storage or the end of the trial. */
  handled: (error: string) => boolean
}

/** One conversation with Mimo about the open carousel; the panel beside the editor and the phone's sheet show the same one. */
export function useMimoChat({ about, context, target, picture, apply, handled }: ChatSetup): MimoChat {
  const t = useTranslations('editor.mimoChat')
  const key = `${STORE}${about}`
  const stored = useSyncExternalStore(noChanges, () => readStored(key), () => null)
  const [own, setOwn] = useState<{ key: string; turns: ChatTurn[] } | null>(null)
  const [message, setMessage] = useState('')
  const [asked, setAsked] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const lock = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  let turns: ChatTurn[] = []
  if (own?.key === key) turns = own.turns
  else if (stored) try { turns = readChatTurns(JSON.parse(stored)) } catch { /* not ours to read: an empty chat */ }

  const keep = (next: ChatTurn[]) => {
    setOwn({ key, turns: next })
    keepTurns(key, next)
  }

  async function send(words: string) {
    const wish = words.trim()
    if (!wish || lock.current) return
    lock.current = true
    dispatchEvent(new Event(MIMO_SENT_EVENT))
    setError(null)
    setAsked(wish)
    setMessage((now) => (now.trim() === wish ? '' : now))
    let answer: ChatAnswer | { error: string } | null = null
    try {
      const response = await fetch('/api/content/chat', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...context(), ...(target && { target }), ...(picture && { picture }), message: wish,
          turns: turns.slice(-10).map(({ from, text, picture }) => ({ from, text, ...(picture && { picture }) })) }),
      })
      answer = await response.json()
    } catch { /* no connection, or a page instead of an answer */ }
    lock.current = false
    // Left meanwhile: nothing was changed there, so nothing is said here.
    if (!alive.current) return
    setAsked(null)
    if (answer && 'reply' in answer) {
      const { reply, unsure } = answer
      const seen = answer.picture && { picture: true }
      keep([...turns, { from: 'owner', text: wish, ...(target && { target }), ...seen }, { from: 'mimo', text: reply, ...apply(answer), ...(unsure.length > 0 && { unsure }), ...seen }])
      return
    }
    // Not answered: the words come back, so nobody types them twice.
    setMessage((now) => now || wish)
    const refusal = answer?.error ?? t('failed')
    if (!handled(refusal)) setError(refusal)
  }

  return {
    turns, message, setMessage, asked, error, send,
    wishSent: (turn, wish) => keep(turns.map((one, at) => (at === turn
      ? { ...one, wishes: one.wishes?.map((entry, index) => (index === wish ? { ...entry, sent: true } : entry)) } : one))),
    clearError: () => setError(null),
  }
}

interface MimoPanelProps {
  /** On the free trial the chat comes with a package: said before a message is typed. */
  trial: boolean
  chat: MimoChat
  mode: 'script' | 'post' | 'reel'
  /** Why nothing can be asked right now, e.g. slides still being made. */
  blocked: string | null
  /** The carousel as it stands, to tell whether Mimo's last change is still in it. */
  slides?: readonly ScriptSlide[]
  caption?: string
  /** What the owner touched on the slides; the next message is about it. */
  target?: ChatTarget | null
  onUntarget?: () => void
  /** Puts one of the two versions of the last change back. */
  onSlides?: (slides: ScriptSlide[]) => void
  onCaption?: (caption: string) => void
  /** An image Mimo reads, which also goes along with a change of a finished slide. */
  attachment?: ImageAttachment
  /** What the attached image is for; else that Mimo reads it. */
  attachmentNote?: string
  /** Asks what the attached picture is for, where that matters. */
  attachmentQuestion?: ReactNode
  /** The photos "@" calls, for a script's slides. */
  photos?: SlidePhotos
  /** The button of a proposed slide change: what it says, or why it is off. */
  wish?: (wish: SlideWish) => { label: string; disabled: boolean }
  onWish?: (turn: number, index: number, wish: SlideWish) => void
  /** Without an answer from Mimo the message can still go to the open slide as it is. */
  direct?: { label: string; onSend: (words: string) => void } | null
  /** Only in the phone's sheet: back to the carousel. */
  onClose?: () => void
}

/** Saying what should change, instead of looking for the button that changes it. */
export function MimoPanel({ trial, chat, mode, blocked, slides, caption, target, onUntarget, onSlides, onCaption, attachment, attachmentNote, attachmentQuestion, photos, wish, onWish, direct, onClose }: MimoPanelProps) {
  // Once answered, the question makes room for the chat; "Ubah" opens it until the next answer.
  const [askAgain, setAskAgain] = useState(false)
  const asking = Boolean(attachmentQuestion && attachment && (!attachment.role || askAgain))
  const t = useTranslations('editor.mimoChat')
  const photoText = useTranslations('editor.slidePhotos')
  const { turns, message, asked, error } = chat
  const list = useRef<HTMLDivElement>(null)
  const working = asked !== null
  const off = blocked !== null || working
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }) }, [turns.length, asked, error])
  const aboutTarget = ({ slide, part }: ChatTarget) => t(part === 'picture' ? 'targetPicture' : 'targetSlide', { number: slide + 1 })
  const lastChange = turns.findLastIndex((turn) => turn.slides || turn.caption)

  const called = slideCalled(message, target?.slide ?? null, slides?.length ?? 0)
  const call = usePhotoCall({ value: message, index: called, photos, disabled: blocked !== null, onText: chat.setMessage, onCall: (text, id) => { chat.setMessage(text); photos?.call(called, id) } })

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (call.onKeyDown(event)) return
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    if (!event.repeat && !off) void chat.send(message)
  }

  return (
    <section aria-label={t('title')} className="flex h-full min-h-0 flex-col bg-white">
      <header className="flex min-h-16 shrink-0 items-center gap-2 border-b border-hairline px-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">{t('title')}</h2>
          <p className="text-xs text-ink-muted">{t(trial ? 'withPackage' : 'free')}</p>
        </div>
        {onClose && (
          <button type="button" onClick={onClose} aria-label={t('close')} className={`-mr-2 ml-auto flex size-11 items-center justify-center rounded-full text-ink-muted hover:bg-zinc-100 hover:text-ink ${FOCUS}`}>
            <X size={20} aria-hidden="true" />
          </button>
        )}
      </header>
      <div ref={list} role="log" aria-label={t('title')} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-width:thin]">
        <Mimo><p>{t(`${mode}.hello`)}</p></Mimo>
        {turns.map((turn, at) => (turn.from === 'owner' ? (
          <Owner key={at} about={turn.target && aboutTarget(turn.target)} picture={turn.picture}>{turn.text}</Owner>
        ) : (
          <Mimo key={at}>
            {turn.text.split('\n').map((line, index) => line.trim() && <p key={index}>{line}</p>)}
            {at === lastChange && turn.slides && slides && onSlides && (
              <Change unsure={turn.unsure} picture={turn.picture} disabled={off} undone={changeUndone(slides, turn.slides.before, turn.slides.after)}
                text={t('slidesChanged', { count: changedSlides(turn.slides.before, turn.slides.after).size })}
                now={[...slides]} before={turn.slides.before} after={turn.slides.after} swap={swapSlides} put={onSlides} />
            )}
            {at === lastChange && turn.caption && caption !== undefined && onCaption && (
              <Change unsure={turn.unsure} picture={turn.picture} disabled={off} undone={caption === turn.caption.before} text={t('captionChanged')}
                now={caption} before={turn.caption.before} after={turn.caption.after} put={onCaption} />
            )}
            {wish && onWish && turn.wishes?.map((one, index) => {
              const { label, disabled } = wish(one)
              return (
                <div key={index} className="rounded-xl border border-hairline bg-zinc-50 p-3">
                  <p>{one.instruction}</p>
                  {one.sent ? (
                    <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-ink-muted"><Check size={14} aria-hidden="true" />{t('wishSent')}</p>
                  ) : (
                    <button type="button" disabled={disabled || off} onClick={() => onWish(at, index, one)}
                      className={`mt-2 inline-flex min-h-10 items-center rounded-full bg-accent px-4 text-sm font-semibold text-white hover:bg-accent-deep disabled:bg-zinc-300 ${FOCUS}`}>{label}</button>
                  )}
                </div>
              )
            })}
          </Mimo>
        )))}
        {asked && <Owner about={target ? aboutTarget(target) : undefined} picture={Boolean(attachment?.image)}>{asked}</Owner>}
        {asked && (
          <div className="flex items-center gap-3">
            <MimoMascot size={28} mood="thinking" className="shrink-0" />
            <p role="status" className="text-sm text-ink-muted">{t('thinking')}</p>
          </div>
        )}
        {error && (
          <div className="space-y-2">
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
            {direct && message.trim() && !off && (
              <button type="button" className={ACTION} onClick={() => direct.onSend(message.trim())}>{direct.label}</button>
            )}
          </div>
        )}
      </div>
      <div className="shrink-0 space-y-2.5 border-t border-hairline px-4 pt-3 pb-4">
        {blocked ? <p role="status" className="text-sm text-ink-muted">{blocked}</p> : (
          <div className={TYPING_HIDDEN}>
            <MimoSuggestions mode={mode} slides={slides ?? []} target={target ?? null} turns={turns} disabled={off} onSend={(words) => void chat.send(words)} />
          </div>
        )}
        {target && (
          <p className="inline-flex min-h-8 items-center gap-1 self-start rounded-lg bg-accent-soft pl-2.5 text-xs font-medium text-accent">
            {aboutTarget(target)}
            <button type="button" onClick={onUntarget} aria-label={t('untarget')} title={t('untarget')} className={`grid size-8 place-items-center rounded-lg hover:text-accent-deep ${FOCUS}`}><X size={14} aria-hidden="true" /></button>
          </p>
        )}
        {attachment?.error && <p role="alert" className="text-xs text-red-700">{attachment.error}</p>}
        <div data-tour="topik" className="rounded-2xl border border-hairline bg-white p-2 focus-within:border-zinc-400">
          {attachment?.image && <div className="px-1.5 pt-1.5"><AttachedImage attachment={attachment} note={attachmentNote || t(mode === 'script' ? 'attachNoteScript' : 'attachNote')} onAsk={attachmentQuestion && !asking ? () => setAskAgain(true) : undefined} />{asking && <div className="mb-2" onClick={(event) => { if (event.target instanceof HTMLInputElement) setAskAgain(false) }}>{attachmentQuestion}</div>}</div>}
          {call.list}
          <GrowingTextarea
            value={message}
            rows={2}
            maxLength={CHAT_MESSAGE_MAX}
            disabled={blocked !== null}
            onChange={(event) => { call.typed(event); chat.setMessage(event.target.value); chat.clearError() }}
            onKeyDown={onKeyDown}
            {...call.field}
            onPaste={attachment?.paste}
            placeholder={t(`${mode}.placeholder`)}
            aria-label={t('message')}
            data-mimo-field=""
            className="block w-full border-0 bg-transparent px-1.5 py-1 text-base text-ink placeholder:text-ink-soft focus:outline-none md:text-sm"
          />
          <div className="mt-1 flex items-center gap-1">
            {attachment && <AttachImageButton attachment={attachment} disabled={off} />}
            <MimoMascot size={32} composer mood={working ? 'thinking' : 'idle'} className="shrink-0" />
            {photos?.slides && !message && <p className="min-w-0 truncate text-xs text-ink-muted">{photoText('at.hint')}</p>}
            <button type="button" aria-label={t('send')} title={t('send')} disabled={off || !message.trim() || attachment?.reading} onClick={() => void chat.send(message)}
              className={`ml-auto grid size-10 shrink-0 place-items-center rounded-full bg-accent text-white hover:bg-accent-deep disabled:bg-zinc-300 ${FOCUS}`}>
              <ArrowUp size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
        {onClose && turns.length > 0 && !working && (
          <button type="button" onClick={onClose} className={`min-h-11 w-full rounded-full border border-hairline text-sm font-semibold text-ink hover:bg-zinc-50 ${TYPING_HIDDEN} ${FOCUS}`}>{t('close')}</button>
        )}
      </div>
    </section>
  )
}

interface LastChangeProps {
  chat: MimoChat
  slides: ScriptSlide[]
  onSlides: (slides: ScriptSlide[]) => void
  disabled: boolean
}

/** With the phone's chat closed: what Mimo just did to the slides, and the way back, until the owner types on. */
export function LastChange({ chat, slides, onSlides, disabled }: LastChangeProps) {
  const t = useTranslations('editor.mimoChat')
  const turn = chat.turns.at(-1)
  const undone = Boolean(turn?.slides && sameSlides(slides, turn.slides.before))
  if (!turn?.slides || chat.asked !== null || (!undone && !sameSlides(slides, turn.slides.after))) return null
  return (
    <div className="flex w-full items-start gap-3 rounded-2xl bg-accent-soft p-3 lg:hidden">
      <MimoMascot size={28} className="shrink-0" />
      <div className="min-w-0 flex-1 space-y-2 text-sm text-ink">
        {turn.text && <p className="line-clamp-2">{turn.text}</p>}
        <Change unsure={turn.unsure} picture={turn.picture} disabled={disabled} undone={undone}
          text={t('slidesChanged', { count: changedSlides(turn.slides.before, turn.slides.after).size })}
          now={slides} before={turn.slides.before} after={turn.slides.after} swap={swapSlides} put={onSlides} />
      </div>
    </div>
  )
}

/** On a phone or tablet the chat opens over the carousel, from one button. */
export function MimoSheet({ dialog, children, className = '' }: { dialog: RefObject<HTMLDialogElement | null>; children: ReactNode; className?: string }) {
  const t = useTranslations('editor.mimoChat')
  const [open, setOpen] = useState(false)
  // A page that is left stays alive, hidden: its open dialog would come back with it.
  const shut = useEffectEvent(() => dialog.current?.close())
  useLayoutEffect(() => () => shut(), [])
  useAboveKeyboard(dialog)
  return (
    <>
      <button
        data-tour="topik"
        type="button"
        onClick={() => { setOpen(true); dialog.current?.showModal() }}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-hairline bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-zinc-50 ${FOCUS} ${className}`}
      >
        <MessageCircle size={18} className="text-accent" aria-hidden="true" />
        {t('open')}
      </button>
      <dialog ref={dialog} onClose={() => setOpen(false)} aria-label={t('title')}
        className="m-0 mt-auto h-[88dvh] max-h-none data-keyboard:h-dvh [@media(max-height:34rem)]:h-dvh w-full max-w-none overflow-hidden rounded-t-3xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px] sm:mx-auto sm:max-w-xl">
        {open && children}
      </dialog>
    </>
  )
}

function Owner({ about, picture, children }: { about?: string; picture?: boolean; children: string }) {
  const t = useTranslations('editor.mimoChat')
  return (
    <div className="flex justify-end"><div className="max-w-[85%] rounded-2xl rounded-br-md bg-zinc-200/70 px-3.5 py-2 text-sm break-words text-ink">
      {about && <p className="text-xs text-ink-muted">{about}</p>}
      {picture && <p className="flex items-center gap-1 text-xs text-ink-muted"><ImageIcon size={12} aria-hidden="true" />{t('withPicture')}</p>}
      <p className="whitespace-pre-wrap">{children}</p>
    </div></div>
  )
}
const Mimo = ({ children }: { children: ReactNode }) => (
  <div className="flex gap-3">
    <MimoMascot size={28} still mood="smile" className="mt-0.5 shrink-0" />
    <div className="min-w-0 flex-1 space-y-2 text-sm leading-6 break-words text-ink">{children}</div>
  </div>
)

interface ChangeProps<T> {
  text: string
  unsure: string[] | undefined
  /** Mimo had the owner's picture in sight, so what the source lacks may come from there. */
  picture?: boolean
  undone: boolean
  disabled: boolean
  now: T
  before: T
  after: T
  /** Puts `to` back where `from` differs from it, as `fill` reads it; without it the whole value is put back. */
  swap?: (now: T, from: T, to: T, fill: T) => T
  put: (value: T) => void
}

/** The latest change can be taken back and put in again; what was typed since is kept for that second click. */
function Change<T>({ text, unsure, picture, undone, disabled, now, before, after, swap = (_now, _from, _to, fill) => fill, put }: ChangeProps<T>) {
  const t = useTranslations('editor.mimoChat')
  const [latest, setLatest] = useState<{ value: T } | null>(null)
  return (
    <>
      {unsure && !undone && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">{t(picture ? 'unsurePicture' : 'unsure', { facts: unsure.join(', ') })}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" className="text-xs text-ink-muted">{undone ? t('undone') : text}</p>
        <button type="button" disabled={disabled} className={ACTION} onClick={() => {
          if (!undone) setLatest({ value: now })
          put(undone ? swap(now, before, after, latest?.value ?? after) : swap(now, after, before, before))
        }}>
          {undone ? <Redo2 size={14} aria-hidden="true" /> : <Undo2 size={14} aria-hidden="true" />}{undone ? t('redo') : t('undo')}
        </button>
      </div>
    </>
  )
}
