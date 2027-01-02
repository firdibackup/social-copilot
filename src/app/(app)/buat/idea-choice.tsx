'use client'

import { ArrowRight, LayoutTemplate, Lightbulb, MessageCircle, X, type LucideIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useEffectEvent, useId, useRef } from 'react'

interface IdeaChoiceProps {
  /** What the owner wrote. */
  text: string
  /** Asked on Threads, where a topic becomes a post with its replies. */
  threads: boolean
  /** Mimo Chat can be used right now. */
  toMimo: boolean
  /** What Mimo Chat still has for a free user, or why it can't be used; null when there is nothing to say. */
  note: string | null
  /** Under "Lihat ide siap pakai": what new ideas cost. */
  readyHint: string
  /** To Mimo Chat, or to the ready ideas where Mimo can't be used. */
  onIdeas: () => void
  onKeep: () => void
  onClose: () => void
}

/**
 * "Cari 10 ide konten" typed as a topic: asked before anything is sent to the AI, because one carousel about ideas is
 * hardly ever what was meant. The browser's Back closes it, as it closes a page on a phone.
 */
export function IdeaChoice({ text, threads, toMimo, note, readyHint, onIdeas, onKeep, onClose }: IdeaChoiceProps) {
  const t = useTranslations('editor.start.choice')
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  // Every way out goes back over the question's own step first, and only then on.
  const next = useRef<'ideas' | 'keep' | null>(null)
  const closed = useEffectEvent(() => (next.current === 'keep' ? onKeep() : next.current === 'ideas' ? onIdeas() : onClose()))

  useEffect(() => {
    const node = dialog.current
    node?.showModal()
    // Its own step in the history, so Back ends the question and not the page.
    if (!window.history.state?.tanyaIde) window.history.pushState({ ...window.history.state, tanyaIde: true }, '')
    // Closed first: what comes next moves the focus, and the page can't take it under an open dialog.
    const onBack = () => {
      node?.close()
      closed()
    }
    window.addEventListener('popstate', onBack)
    return () => {
      window.removeEventListener('popstate', onBack)
      node?.close()
    }
  }, [])

  const leave = (way: 'ideas' | 'keep' | null = null) => {
    next.current = way
    window.history.back()
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby={title}
      onCancel={(event) => { event.preventDefault(); leave() }}
      onClick={(event) => { if (event.target === dialog.current) leave() }}
      className="m-0 mt-auto w-full max-w-none rounded-t-3xl bg-white p-0 text-ink shadow-[0_24px_60px_-12px_rgb(20_21_31/0.28)] backdrop:bg-[rgba(20,21,31,0.36)] sm:m-auto sm:w-[440px] sm:rounded-3xl"
    >
      <div className="p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2 id={title} className="text-lg font-semibold text-balance">{t('title')}</h2>
          <button type="button" onClick={() => leave()} aria-label={t('close')} className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink">
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 rounded-xl bg-zinc-100 px-3 py-2.5 text-sm"><span className="line-clamp-2 break-words">“{text}”</span></p>
        <p className="mt-3 text-sm text-pretty text-ink-muted">{t(threads ? 'explainThreads' : 'explain')}</p>
        {note && <p className="mt-1 text-sm text-pretty text-ink">{note}</p>}
        <div className="mt-4 flex flex-col gap-2.5">
          {toMimo
            ? <Way main icon={MessageCircle} name={t('mimo')} hint={t('mimoHint')} onClick={() => leave('ideas')} />
            : <Way main icon={Lightbulb} name={t('ready')} hint={readyHint} onClick={() => leave('ideas')} />}
          <Way icon={LayoutTemplate} name={t(threads ? 'keepThreads' : 'keep')} hint={t('keepHint')} onClick={() => leave('keep')} />
        </div>
      </div>
    </dialog>
  )
}

function Way({ main = false, icon: Icon, name, hint, onClick }: { main?: boolean; icon: LucideIcon; name: string; hint: string; onClick: () => void }) {
  return (
    <button type="button" autoFocus={main} onClick={onClick}
      className={`flex min-h-16 w-full items-center gap-3.5 rounded-2xl px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${main ? 'bg-accent text-white hover:bg-accent-deep' : 'border border-zinc-300 bg-white hover:bg-zinc-50'}`}>
      <Icon size={22} className="shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{name}</span>
        <span className={`block text-sm text-pretty ${main ? 'text-white/90' : 'text-ink-muted'}`}>{hint}</span>
      </span>
      <ArrowRight size={18} className="shrink-0" aria-hidden="true" />
    </button>
  )
}
