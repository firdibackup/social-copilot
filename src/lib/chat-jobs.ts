import 'server-only'
import type { ContentLanguage, Locale } from './ai-language'
import { answerChat, persistableParts, summarizeChat, type UserTurn } from './chat-ai'
import { addMessage, getMessage, getSession, loadHistory } from './chat'
import type { ChatEvent, ChatStep } from './chat-options'
import { describeError } from './errors'
import { db, unwrap } from './supabase'

/**
 * Mimo answers in the background. The route stores the owner's message and a job; the worker (`npm run worker`)
 * claims the job, answers and stores the answer, so it arrives even when the owner closes the tab, and is not
 * bound to a web request's time limit. The chat follows the job (followChatJob) and picks it up again after a reload.
 */

/** How often the worker says it is still on a job; claim_chat_job retakes one silent for 90 seconds. */
const HEARTBEAT_MS = 20_000
/** How often a follower looks at the job. */
const FOLLOW_INTERVAL_MS = 700
/** How often the answer being written is stored at most: the text so far, never word by word. */
const PARTIAL_INTERVAL_MS = 700
/** A follower stops before the web request's limit; the chat then follows again. */
const FOLLOW_MAX_MS = 240_000

export interface ChatJobPayload {
  turn: UserTurn
  deepSearch: boolean
  /** The language Mimo answers the owner in, and the brand's content language. */
  language: Locale
  contentLanguage: ContentLanguage
  /** Whether this message started the conversation, for the chat's address bar. */
  created: boolean
}

interface ChatJobRow {
  id: string
  user_id: string
  account_id: string
  session_id: string
  user_message_id: string
  assistant_message_id: string | null
  payload: ChatJobPayload
  status: 'pending' | 'running' | 'done' | 'failed'
  tool: string | null
}

/** What a follower reads every time it looks; not the payload, which may hold the owner's images. */
interface FollowedJob extends Pick<ChatJobRow, 'session_id' | 'user_message_id' | 'assistant_message_id' | 'status' | 'tool'> {
  created: boolean | null
  partial: string | null
  steps: ChatStep[]
}

const FOLLOW_COLUMNS = 'session_id, user_message_id, assistant_message_id, status, tool, partial, steps, created:payload->created'

/** The conversation's previous message is still being answered; chat_jobs_one_active lets one through at a time. */
export class StillAnsweringError extends Error {
  override name = 'StillAnsweringError'
}

/**
 * Queues the answer to `userMessageId`. `usageDay` is the day the message was counted on: the database gives the use
 * back when the job fails.
 */
export async function enqueueChatJob(
  userId: string,
  accountId: string,
  sessionId: string,
  userMessageId: string,
  payload: ChatJobPayload,
  usageDay: string,
): Promise<string> {
  const result = await db()
    .from('chat_jobs')
    .insert({ user_id: userId, account_id: accountId, session_id: sessionId, user_message_id: userMessageId, payload, usage_day: usageDay })
    .select('id')
    .single()
  if (result.error?.code === '23505') throw new StillAnsweringError()
  return (unwrap(result) as { id: string }).id
}

/** The conversation's job that is still waiting or being answered: one at a time, so answers keep their order. */
export async function getActiveChatJob(userId: string, sessionId: string): Promise<{ id: string; tool: string | null } | null> {
  const rows = unwrap(
    await db()
      .from('chat_jobs')
      .select('id, tool')
      .eq('user_id', userId)
      .eq('session_id', sessionId)
      .in('status', ['pending', 'running'])
      .order('created_at', { ascending: false })
      .limit(1),
  ) as { id: string; tool: string | null }[]
  return rows[0] ?? null
}

async function loadJob(userId: string, id: string): Promise<FollowedJob | null> {
  return unwrap(await db().from('chat_jobs').select(FOLLOW_COLUMNS).eq('id', id).eq('user_id', userId).maybeSingle()) as FollowedJob | null
}

/** The worker's next job, or null when none waits. */
export async function claimChatJob(): Promise<ChatJobRow | null> {
  const rows = unwrap(await db().rpc('claim_chat_job')) as ChatJobRow[] | null
  return rows?.[0] ?? null
}

/**
 * Ends the job and drops what it held of the owner's message and attachments; only `created` stays, for the chat
 * that follows it. Only while the job is still running: a job retaken after 90 silent seconds is not ended twice.
 */
async function endJob(id: string, created: boolean, values: { status: 'done' | 'failed'; assistant_message_id?: string }): Promise<void> {
  unwrap(
    await db()
      .from('chat_jobs')
      .update({ ...values, payload: { created }, tool: null, partial: null, steps: [], finished_at: new Date().toISOString() })
      .eq('id', id)
      .eq('status', 'running'),
  )
}

/**
 * Keeps on the job what the chat shows while Mimo works: its tools and the text so far. A tool is stored at once,
 * text at most every PARTIAL_INTERVAL_MS. Only for the waiting owner, so a write that fails is let go.
 */
function progressOf(jobId: string) {
  // How many calls of each tool still run; a turn may ask for the same one twice.
  const running = new Map<string, number>()
  let text = ''
  let savedAt = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const save = (values: Record<string, unknown>) =>
    void db().from('chat_jobs').update(values).eq('id', jobId).eq('status', 'running').then(undefined, () => undefined)
  const count = (name: string, change: number) => {
    running.set(name, (running.get(name) ?? 0) + change)
    const steps: ChatStep[] = [...running].map(([step, calls]) => ({ name: step, done: calls === 0 }))
    save({ steps, ...(change > 0 ? { tool: name } : {}) })
  }
  return {
    onTool: (name: string) => count(name, 1),
    onToolDone: (name: string) => count(name, -1),
    onText: (written: string) => {
      text = written
      timer ??= setTimeout(() => {
        timer = undefined
        savedAt = Date.now()
        save({ partial: text })
      }, Math.max(0, savedAt + PARTIAL_INTERVAL_MS - Date.now()))
    },
    stop: () => clearTimeout(timer),
  }
}

/**
 * Answers one claimed job: Mimo's reply becomes a message of the conversation. Never throws: a failure ends the job
 * as failed, and the chat tells the owner. The summary of a long conversation is brought up to date afterwards.
 */
export async function processChatJob(job: ChatJobRow): Promise<void> {
  const { user_id: userId, account_id: accountId, payload } = job
  const beat = setInterval(() => {
    void db().from('chat_jobs').update({ claimed_at: new Date().toISOString() }).eq('id', job.id).eq('status', 'running')
      .then(undefined, () => undefined)
  }, HEARTBEAT_MS)
  const { stop, ...progress } = progressOf(job.id)
  try {
    const session = await getSession(userId, accountId, job.session_id)
    if (!session) throw new Error('percakapan sudah dihapus')
    // The owner's message is already stored: Mimo gets it as this turn, not as history.
    const history = (await loadHistory(session)).filter((message) => message.id !== job.user_message_id)
    const reply = await answerChat({
      userId,
      accountId,
      session,
      history,
      turn: payload.turn,
      deepSearch: payload.deepSearch,
      language: payload.language,
      contentLanguage: payload.contentLanguage,
      ...progress,
    })
    // Signed profile pictures never enter the database, so the stored answer shows competitors without them.
    const assistant = await addMessage(userId, job.session_id, { role: 'assistant', content: reply.content, parts: persistableParts(reply.parts) })
    await endJob(job.id, payload.created, { status: 'done', assistant_message_id: assistant.id })
    await summarizeChat(userId, session, payload.language).catch((error: unknown) => console.error('[mimo] ringkasan gagal:', describeError(error)))
  } catch (error) {
    console.error('[mimo] jawaban gagal dibuat:', describeError(error))
    await endJob(job.id, payload.created === true, { status: 'failed' }).catch((failure: unknown) => console.error('[mimo] status pekerjaan gagal disimpan:', describeError(failure)))
  } finally {
    stop()
    clearInterval(beat)
  }
}

/**
 * Follows a job for the chat: a `tool` event whenever Mimo's tools or its text moved on, then `done` with both messages or
 * `error`. Returns false when the time is up before the job ended: the chat follows again. `failed` is the text
 * the owner reads when the answer could not be made.
 */
export async function followChatJob(
  userId: string,
  jobId: string,
  send: (event: ChatEvent) => void,
  failed: string,
  signal?: AbortSignal,
): Promise<boolean> {
  const until = Date.now() + FOLLOW_MAX_MS
  let shown = ''
  while (Date.now() < until && !signal?.aborted) {
    const job = await loadJob(userId, jobId)
    if (!job) {
      send({ type: 'error', sessionId: '', message: failed })
      return true
    }
    if (job.status === 'failed') {
      send({ type: 'error', sessionId: job.session_id, message: failed })
      return true
    }
    if (job.status === 'done') {
      const [user, assistant] = await Promise.all([
        getMessage(userId, job.session_id, job.user_message_id),
        job.assistant_message_id ? getMessage(userId, job.session_id, job.assistant_message_id) : null,
      ])
      if (!user || !assistant) send({ type: 'error', sessionId: job.session_id, message: failed })
      else send({ type: 'done', sessionId: job.session_id, created: job.created === true, user, assistant })
      return true
    }
    const event: ChatEvent = { type: 'tool', name: job.tool, steps: job.steps, text: job.partial ?? '' }
    const state = JSON.stringify(event)
    if (state !== shown && (shown || job.tool || job.partial)) {
      shown = state
      send(event)
    }
    await new Promise((resolve) => setTimeout(resolve, FOLLOW_INTERVAL_MS))
  }
  return false
}
