'use client'

import { useTranslations, useLocale } from 'next-intl'

import { Check, History, LoaderCircle } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { memo, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useAboveKeyboard } from '@/components/growing-textarea'
import { Notice } from '@/components/notice'
import { isTrialLimit, showUpgradeDialog } from '@/components/upgrade-dialog'
import { MimoMascot } from '@/components/mimo-mascot'
import {
  isResultPart,
  pdfPlaceholder,
  shortcutNeedsInput,
  suggestionContext,
  suggestionsFor,
  TOOL_LABELS,
  type ChatEvent,
  type ChatMessageView,
  type ChatPart,
  type ChatStep,
  type MimoShortcut,
} from '@/lib/chat-options'
import { ideaRequest } from '@/lib/idea-request'
import { takeForMimo } from '@/lib/mimo-carry'
import type { CardContext } from './card-frame'
import { AttachmentBubble, PartView } from './cards'
import { ChatComposer, type Draft } from './composer'
import { ConversationLink as Link } from './conversation-link'
import { useMimoScope } from './mimo-provider'
import { NEW_CHAT_HREF, receiveAnswer, mimoKeys } from './mimo-query'
import { RichText } from './rich-text'
import { MimoShortcuts, StraightToCreate } from './shortcuts'


interface MimoChatProps {
  sessionId: string | null
  messages: ChatMessageView[]
  /** The answer the worker is still making for this conversation, e.g. after a reload: the chat follows it. */
  activeJob: { id: string; tool: string | null } | null
  products: CardContext['products']
  defaultDensity: CardContext['defaultDensity']
  references: CardContext['references']
  brand: CardContext['brand']
  /** Intel Kompetitor runs per day on the plan; 0 locks the switch. */
  researchDaily: number
}

/** The message on its way: shown at once, with what Mimo is doing, until the stored one comes back. */
interface Pending {
  text: string
  parts: ChatPart[]
  progress: Progress
}

/** What Mimo has done so far: the tool it last started, all of them, and the answer as far as it is written. */
interface Progress {
  tool: string | null
  steps: ChatStep[]
  text: string
}

const STARTING: Progress = { tool: null, steps: [], text: '' }
/** An owner who scrolled further up than this is reading: the answer grows without pulling them down. */
const NEAR_BOTTOM_PX = 120

/** How many more times the chat follows a job whose stream ended early (a cut connection, or the route's time). */
const MAX_FOLLOWS = 8
const FOLLOW_AGAIN_MS = 1_000

/** Reads the route's NDJSON lines as they arrive. */
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as ChatEvent
    if (done) break
  }
  if (buffer.trim()) yield JSON.parse(buffer) as ChatEvent
}

/**
 * The open conversation with Mimo. Sent messages show from the stream's `done` event until the page's own data has
 * them; opening another conversation starts over, but keeps the Deep Search toggle.
 */
export function MimoChat({ sessionId, messages, activeJob, products, defaultDensity, references, brand, researchDaily }: MimoChatProps) {
  const t = useTranslations('mimo.chat')
  const locale = useLocale()
  const router = useRouter()
  const client = useQueryClient()
  const { scope, isCurrent } = useMimoScope()
  const [received, setReceived] = useState<ChatMessageView[]>([])
  const [pending, setPending] = useState<Pending | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** The job picked up after a reload: how far Mimo is, and whether its answer has arrived. */
  const [followed, setFollowed] = useState<{ id: string; progress: Progress; over: boolean } | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [deepSearch, setDeepSearch] = useState(false)
  const [openId, setOpenId] = useState(sessionId)
  /** The conversation a first message just opened: its cards work before the page has loaded it. */
  const [startedId, setStartedId] = useState<string | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const writing = useRef<HTMLDivElement>(null)
  useAboveKeyboard(writing)
  const atBottom = useRef(true)
  /** Makes a repeated shortcut draft count again (Draft.at). */
  const shortcutDrafts = useRef(0)
  /** Synchronous per-conversation guard for two clicks before React commits the pending state. */
  const sending = useRef(new Set<string | null>())
  /** The jobs this tab already follows, so a refetched conversation doesn't start a second follower. */
  const jobs = useRef(new Set<string>())
  /** The conversation on screen, for a stream that ends after the owner opened another one. */
  const live = useRef<string | null | undefined>(sessionId)

  useLayoutEffect(() => {
    // Before old async work can paint into a newly committed conversation.
    live.current = sessionId
    return () => { live.current = undefined }
  }, [sessionId])
  if (openId !== sessionId) {
    setOpenId(sessionId)
    setStartedId(null)
    setReceived([])
    setPending(null)
    // The error stays when the first message just opened its conversation (its answer failed to save).
    if (openId !== null) setError(null)
  }

  const known = new Set(messages.map((message) => message.id))
  const shown = [...messages, ...received.filter((message) => !known.has(message.id))]
  // Mimo is still answering a message sent before this page was opened: no pending bubble, the message is stored.
  const resumed = activeJob && !pending && !(followed?.id === activeJob.id && followed.over)
    ? followed?.id === activeJob.id ? followed.progress : { ...STARTING, tool: activeJob.tool }
    : null
  const context = pending || resumed ? null : suggestionContext(shown)
  const count = shown.length
  const waiting = pending !== null || resumed !== null
  const progress = pending?.progress ?? resumed

  useEffect(() => {
    const element = scroller.current
    // An empty chat starts at its greeting, not at the last shortcut.
    if (element && (count > 0 || waiting)) element.scrollTop = element.scrollHeight
  }, [count, waiting])

  useEffect(() => {
    const element = scroller.current
    if (element && progress && atBottom.current) element.scrollTop = element.scrollHeight
  }, [progress])

  /**
   * Reads a job's events: what Mimo is doing, then its answer or failure. `finished` once that last event came;
   * `jobId` is the job a new message was given. `resumedId` is the job being picked up after a reload.
   */
  async function consume(
    body: ReadableStream<Uint8Array>,
    startedIn: string | null,
    here: () => boolean,
    resumedId?: string,
  ): Promise<{ finished: boolean; jobId: string | null }> {
    let finished = false
    let jobId: string | null = null
    try {
      for await (const event of readEvents(body)) {
        if (event.type === 'job') {
          jobId = event.id
          jobs.current.add(event.id)
          continue
        }
        // Keep consuming the body after navigation, so the conversation's data is right when the owner comes back.
        if (event.type !== 'tool') {
          finished = true
          if (event.type === 'done') await receiveAnswer(client, scope, event, isCurrent)
          else if (isCurrent()) {
            await Promise.all([
              ...(event.sessionId ? [client.invalidateQueries({ queryKey: mimoKeys.conversation(scope, event.sessionId) })] : []),
              client.invalidateQueries({ queryKey: mimoKeys.sessions(scope) }),
            ])
          }
        }
        if (!here()) continue
        if (event.type === 'tool') {
          const progress = { tool: event.name, steps: event.steps, text: event.text }
          setPending((current) => current && { ...current, progress })
          if (resumedId) setFollowed({ id: resumedId, progress, over: false })
        } else if (event.type === 'done') {
          setReceived((current) => [...current, event.user, event.assistant])
          setPending(null)
          if (event.created) setStartedId(event.sessionId)
          if (event.created) window.history.replaceState(null, '', `/mimo?sesi=${event.sessionId}`)
          router.refresh()
        } else {
          setPending(null)
          setError(event.message)
          if (!sessionId && event.sessionId) window.history.replaceState(null, '', `/mimo?sesi=${event.sessionId}`)
          router.refresh()
        }
      }
    } catch {
      // A cut connection: the worker still stores the answer.
    }
    return { finished, jobId }
  }

  /** Picks up the answer the worker is still making for the open conversation, e.g. after a reload. */
  async function follow(jobId: string, startedIn: string) {
    const here = () => isCurrent() && live.current === startedIn
    let finished = false
    for (let round = 0; !finished && round <= MAX_FOLLOWS; round += 1) {
      if (round > 0) await new Promise((resolve) => window.setTimeout(resolve, FOLLOW_AGAIN_MS))
      const response = await fetch(`/api/sigap/chat?job=${jobId}`).catch(() => null)
      if (response?.ok && response.body) finished = (await consume(response.body, startedIn, here, jobId)).finished
    }
    if (!here()) return
    setFollowed({ id: jobId, progress: STARTING, over: true })
    // Also when it never finished here: the stored conversation says whether the job is still running.
    void client.invalidateQueries({ queryKey: mimoKeys.conversation(scope, startedIn) })
  }

  const activeJobId = activeJob?.id ?? null
  useEffect(() => {
    if (!activeJobId || !sessionId || jobs.current.has(activeJobId)) return
    jobs.current.add(activeJobId)
    void follow(activeJobId, sessionId)
    // Once per job: `follow` reads the newest state through refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeJobId, sessionId])

  const showCarried = useEffectEvent((text: string) => {
    if (researchDaily > 0 && ideaRequest(text) === 'competitors') setDeepSearch(true)
    setDraft({ text, at: ++shortcutDrafts.current, join: true })
  })
  // Text brought from Buat waits in the box of the new chat; only the owner sends it.
  useEffect(() => {
    if (sessionId) return
    const timer = setTimeout(() => {
      const carried = takeForMimo(scope)
      if (carried) showCarried(carried)
    }, 0)
    return () => clearTimeout(timer)
  }, [sessionId, scope])

  /** A shortcut card: an @username goes to the box with Intel Kompetitor on; the rest go to Mimo at once. */
  function pickShortcut(shortcut: MimoShortcut) {
    const text = t(`shortcuts.${shortcut}.prompt`)
    if (shortcutNeedsInput(shortcut)) {
      if (researchDaily > 0) setDeepSearch(true)
      setDraft({ text, at: ++shortcutDrafts.current })
    } else {
      void send(text, [])
    }
  }

  /** Sends one message; true once the route took it (the composer then clears). */
  async function send(text: string, files: File[]): Promise<boolean> {
    const startedIn = sessionId
    if (sending.current.has(startedIn) || pending || resumed) return false
    sending.current.add(startedIn)
    const unlock = () => sending.current.delete(startedIn)
    /** Still on the conversation the message went to. */
    const here = () => isCurrent() && live.current === startedIn && window.location.pathname === '/mimo' && (new URLSearchParams(window.location.search).get('sesi') || null) === startedIn
    setError(null)
    const form = new FormData()
    form.set('text', text)
    if (sessionId) form.set('sessionId', sessionId)
    if (deepSearch && researchDaily > 0) form.set('deepSearch', '1')
    for (const file of files) form.append('files', file)
    const parts: ChatPart[] = files.map((file) => ({
      type: 'attachment',
      kind: file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf') ? 'pdf' : 'image',
      name: file.name,
      size: file.size,
    }))
    setPending({ text, parts, progress: STARTING })

    let response: Response
    try {
      response = await fetch('/api/sigap/chat', { method: 'POST', body: form })
    } catch {
      if (here()) {
        setPending(null)
        setError(t('failed'))
        unlock()
        return false
      }
      unlock()
      return true
    }
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null
      if (here()) {
        setPending(null)
        if (isTrialLimit(body?.error)) void showUpgradeDialog((href) => router.push(href), 'chat')
        setError(body?.error ?? t('failed'))
        unlock()
        return false
      }
      unlock()
      return true
    }

    const first = await consume(response.body, startedIn, here)
    const { jobId } = first
    let { finished } = first
    // A cut connection or the route's time limit: the worker still answers, so the job is followed again.
    for (let round = 0; !finished && jobId && round < MAX_FOLLOWS; round += 1) {
      await new Promise((resolve) => window.setTimeout(resolve, FOLLOW_AGAIN_MS))
      const again = await fetch(`/api/sigap/chat?job=${jobId}`).catch(() => null)
      if (again?.ok && again.body) finished = (await consume(again.body, startedIn, here)).finished
    }
    if (!finished && here()) {
      setPending(null)
      setError(t('cutOff'))
      if (startedIn) void client.invalidateQueries({ queryKey: mimoKeys.conversation(scope, startedIn) })
      void client.invalidateQueries({ queryKey: mimoKeys.sessions(scope) })
    }
    unlock()
    return true
  }

  // The cards keep one `ask`, so a growing answer doesn't draw every older message again.
  const latestSend = useRef(send)
  useLayoutEffect(() => { latestSend.current = send })
  const ask = useCallback((text: string) => void latestSend.current(text, []), [])
  const shared = useMemo(
    () => ({ sessionId: sessionId ?? startedId, ask: waiting ? null : ask, products, defaultDensity, references, brand }),
    [sessionId, startedId, waiting, ask, products, defaultDensity, references, brand],
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-hairline px-4 py-2 md:hidden">
        <Link href="/mimo?riwayat=1" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm text-ink-muted hover:bg-zinc-100">
          <History size={16} aria-hidden="true" />
          {t('history')}
        </Link>
        {sessionId && (
          <Link href={NEW_CHAT_HREF} className="ml-auto inline-flex h-8 items-center rounded-lg px-2 text-sm font-medium text-accent hover:bg-accent-soft">
            {t('newChat')}
          </Link>
        )}
      </div>

      <div
        ref={scroller}
        onScroll={({ currentTarget: box }) => { atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < NEAR_BOTTOM_PX }}
        className="min-h-0 flex-1 overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6">
          {shown.length === 0 && !pending && !resumed && <EmptyState research={researchDaily > 0} onPick={pickShortcut} />}
          {shown.map((message) =>
            message.role === 'user' ? (
              <UserMessage key={message.id} content={message.content} parts={message.parts} />
            ) : (
              <AssistantMessage key={message.id} message={message} shared={shared} />
            ),
          )}
          {pending && (
            <>
              <UserMessage content={pending.text} parts={pending.parts} />
              <AnswerInProgress {...pending.progress} />
            </>
          )}
          {resumed && <AnswerInProgress {...resumed} />}
        </div>
      </div>

      <div ref={writing} className="shrink-0 border-t border-hairline bg-paper">
        <div className="mx-auto w-full max-w-3xl space-y-2 px-4 pt-3 pb-4">
          {context && context !== 'empty' && (
            <SuggestedPrompts
              suggestions={suggestionsFor(context, locale)}
              onPick={(text) => setDraft({ text, at: Date.now() })}
            />
          )}
          {error && <Notice tone="error">{error}</Notice>}
          <ChatComposer
            busy={pending !== null || resumed !== null}
            deepSearch={deepSearch && researchDaily > 0}
            researchDaily={researchDaily}
            onToggleDeepSearch={() => setDeepSearch(researchDaily > 0 && !deepSearch)}
            onSend={send}
            draft={draft}
          />
        </div>
      </div>
    </div>
  )
}

/** What this page is for, said before anything else: answers and lists of ideas, not a finished post. */
function EmptyState({ research, onPick }: { research: boolean; onPick: (shortcut: MimoShortcut) => void }) {
  const t = useTranslations('mimo.chat')
  return (
    <div className="space-y-5 sm:pt-4">
      <div className="flex items-start gap-3 sm:items-center sm:gap-4">
        <MimoMascot size={64} composer className="shrink-0" />
        <div className="min-w-0 rounded-2xl rounded-tl-md border border-hairline bg-white px-4 py-3 sm:px-5 sm:py-4">
          <h1 className="text-base font-semibold text-ink sm:text-lg">{t('startTitle')}</h1>
          <p className="mt-1 text-sm text-pretty text-ink-muted">{t('startText')}</p>
        </div>
      </div>
      <StraightToCreate className="sm:hidden" />
      <MimoShortcuts research={research} onPick={onPick} />
      <StraightToCreate className="max-sm:hidden" />
    </div>
  )
}

/** The owner's text without the PDF's placeholder line, which the file chip already shows. */
function userText(content: string, parts: ChatPart[]): string {
  const placeholders = new Set(
    parts.flatMap((part) => (part.type === 'attachment' && part.kind === 'pdf' ? [pdfPlaceholder(part.name)] : [])),
  )
  return content
    .split('\n')
    .filter((line) => !placeholders.has(line))
    .join('\n')
    .trim()
}

const UserMessage = memo(function UserMessage({ content, parts }: { content: string; parts: ChatPart[] }) {
  const text = userText(content, parts)
  const files = parts.flatMap((part) => (part.type === 'attachment' ? [part] : []))
  return (
    <div className="flex flex-col items-end gap-1.5">
      {files.length > 0 && (
        <div className="flex max-w-[85%] flex-wrap justify-end gap-1.5">
          {files.map((file, index) => (
            <AttachmentBubble key={`${file.name}-${index}`} kind={file.kind} name={file.name} size={file.size} />
          ))}
        </div>
      )}
      {text && (
        <p className="max-w-[85%] rounded-2xl rounded-br-md bg-zinc-100 px-4 py-2.5 text-sm break-words whitespace-pre-wrap text-ink">
          {text}
        </p>
      )}
    </div>
  )
})

/** Mimo beside a message: a still smile, or a live, thinking face while the answer is on its way. */
function MimoMark({ live = false }: { live?: boolean }) {
  return <MimoMascot size={28} still={!live} mood={live ? 'thinking' : 'smile'} className="mt-0.5 shrink-0" />
}

const AssistantMessage = memo(function AssistantMessage({ message, shared }: { message: ChatMessageView; shared: Omit<CardContext, 'messageId'> }) {
  const context = useMemo(() => ({ ...shared, messageId: message.id }), [shared, message.id])
  const hasResult = message.parts.some(isResultPart)
  return (
    <div className="flex gap-3">
      <MimoMark />
      <div className="min-w-0 flex-1 space-y-3">
        {message.parts.map((part, index) => (
          <PartView key={index} part={part} context={context} folded={hasResult} />
        ))}
        {message.content && <RichText text={message.content} />}
      </div>
    </div>
  )
})

/** The answer on its way: the tools that are through keep a check mark, the running one turns, the text grows below. */
function AnswerInProgress({ tool, steps, text }: Progress) {
  const labels = useTranslations('mimo.options')
  const known = steps.filter((step): step is ChatStep & { name: keyof typeof TOOL_LABELS } => Object.hasOwn(TOOL_LABELS, step.name))
  const running = known.filter((step) => !step.done)
  // A worker from before the steps only says which tool it is on.
  const current = running.length > 0 ? running.map((step) => step.name) : steps.length === 0 && tool && Object.hasOwn(TOOL_LABELS, tool) ? [tool as keyof typeof TOOL_LABELS] : []
  return (
    <div className="flex gap-3">
      <MimoMark live />
      <div className="min-w-0 flex-1 space-y-3 pt-1.5">
        <ul className="space-y-1.5 text-sm text-ink-muted empty:hidden" role="status">
          {known.filter((step) => step.done).map((step) => (
            <li key={step.name} className="flex items-center gap-2">
              <Check size={14} className="shrink-0 text-accent" aria-hidden="true" />
              {labels(`toolsDone.${step.name}`)}
              <span className="sr-only">{labels('stepDone')}</span>
            </li>
          ))}
          {current.map((name) => <Doing key={name} label={labels(`tools.${name}`)} />)}
          {current.length === 0 && !text && <Doing label={labels('thinking')} />}
        </ul>
        {/* Outside the status: a screen reader would read every piece again. The stored answer takes its place. */}
        {text && <RichText text={text} />}
      </div>
    </div>
  )
}

function Doing({ label }: { label: string }) {
  return (
    <li className="flex items-center gap-2">
      <LoaderCircle size={14} className="shrink-0 animate-spin" aria-hidden="true" />
      {label}
    </li>
  )
}

function SuggestedPrompts({ suggestions, onPick }: { suggestions: string[]; onPick: (text: string) => void }) {
  const t = useTranslations('mimo.chat')
  return (
    <div data-tour="mimo-saran" className="flex flex-wrap gap-1.5" aria-label={t('suggestions')}>
      {suggestions.map((suggestion) => (
        <button
          key={suggestion}
          type="button"
          onClick={() => onPick(suggestion)}
          className="rounded-full border border-hairline bg-paper px-3 py-1 text-xs font-medium text-zinc-700 transition-colors hover:border-zinc-300 hover:text-ink"
        >
          {suggestion}
        </button>
      ))}
    </div>
  )
}
