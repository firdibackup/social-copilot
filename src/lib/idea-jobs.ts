import 'server-only'
import type { ContentLanguage } from './ai-language'
import { aiErrorMessage, loadAccountBrandContext } from './ai'
import { loadScriptSources, suggestIdeas } from './content-ai'
import { describeError } from './errors'
import { addIdeas, recentTitles } from './ideas'
import { db, unwrap } from './supabase'

/**
 * Cari ide in the background. The action queues a job; the worker (`npm run worker`) finds the ideas and stores them
 * with the account's other ideas, so they arrive even when the owner closes the tab. The button follows the job and
 * picks it up again after a reload.
 */

/** How often the worker says it is still on a job; claim_idea_job retakes one silent for 90 seconds. */
const HEARTBEAT_MS = 20_000

export type IdeaJobStatus = 'pending' | 'running' | 'done' | 'failed'

/** What the button needs to know about a search. */
export interface IdeaJobState {
  id: string
  status: IdeaJobStatus
  error: string | null
}

interface IdeaJobRow extends IdeaJobState {
  user_id: string
  account_id: string
  language: ContentLanguage
}

const STATE = 'id, status, error'

/** The account's search that is still waiting or running, if any. */
export async function getActiveIdeaJob(userId: string, accountId: string): Promise<IdeaJobState | null> {
  const rows = unwrap(
    await db().from('idea_jobs').select(STATE).eq('user_id', userId).eq('account_id', accountId)
      .in('status', ['pending', 'running']).limit(1),
  ) as IdeaJobState[]
  return rows[0] ?? null
}

export async function getIdeaJob(userId: string, accountId: string, id: string): Promise<IdeaJobState | null> {
  return unwrap(
    await db().from('idea_jobs').select(STATE).eq('id', id).eq('user_id', userId).eq('account_id', accountId).maybeSingle(),
  ) as IdeaJobState | null
}

/** Queues a search for the account, or returns the one already going: one at a time. */
export async function enqueueIdeaJob(userId: string, accountId: string, language: ContentLanguage): Promise<string> {
  const active = await getActiveIdeaJob(userId, accountId)
  if (active) return active.id
  const { data, error } = await db().from('idea_jobs').insert({ user_id: userId, account_id: accountId, language }).select('id').single()
  if (!error) return (data as { id: string }).id
  // Another click won the race (idea_jobs_one_active): join its search.
  if (error.code === '23505') {
    const joined = await getActiveIdeaJob(userId, accountId)
    if (joined) return joined.id
  }
  throw new Error(`Supabase: ${error.message}`)
}

/** The worker's next job, or null when none waits. */
export async function claimIdeaJob(): Promise<IdeaJobRow | null> {
  const rows = unwrap(await db().rpc('claim_idea_job')) as IdeaJobRow[] | null
  return rows?.[0] ?? null
}

/** Ends the job, only while it is still running: one retaken after 90 silent seconds is not ended twice. */
async function endJob(id: string, values: { status: 'done' } | { status: 'failed'; error: string }): Promise<void> {
  unwrap(await db().from('idea_jobs').update({ ...values, finished_at: new Date().toISOString() }).eq('id', id).eq('status', 'running'))
}

/**
 * Finds the ideas of one claimed job and adds them to the account's list; suggestIdeas charges for them and refunds a
 * failure. Never throws: a failure ends the job as failed with the text the owner reads.
 */
export async function processIdeaJob(job: IdeaJobRow): Promise<void> {
  const { user_id: userId, account_id: accountId } = job
  const beat = setInterval(() => {
    void db().from('idea_jobs').update({ claimed_at: new Date().toISOString() }).eq('id', job.id).eq('status', 'running')
      .then(undefined, () => undefined)
  }, HEARTBEAT_MS)
  try {
    const brand = await loadAccountBrandContext(userId, accountId)
    if (!brand) {
      await endJob(job.id, { status: 'failed', error: 'Lengkapi Brand dulu, minimal nama dan deskripsi, supaya idenya sesuai bisnis Anda.' })
      return
    }
    const [recent, sources] = await Promise.all([recentTitles(userId, accountId), loadScriptSources(userId, accountId)])
    await suggestIdeas(userId, brand, recent, (ideas) => addIdeas(userId, accountId, ideas), job.language, sources)
    await endJob(job.id, { status: 'done' })
  } catch (error) {
    console.error('[ide] gagal dibuat:', describeError(error))
    await endJob(job.id, { status: 'failed', error: aiErrorMessage(error) })
      .catch((failure: unknown) => console.error('[ide] status pekerjaan gagal disimpan:', describeError(failure)))
  } finally {
    clearInterval(beat)
  }
}
