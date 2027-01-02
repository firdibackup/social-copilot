import 'server-only'
import { removeUnusedAttachment } from './attachments'
import { type IdeaAttachment, readIdeaAttachment } from './attachment-options'
import type { SuggestedIdea } from './content-ai'
import { describeError } from './errors'
import { parseScript, type ScriptSlide } from './script-options'
import { db, unwrap } from './supabase'

/** What a topic longer than an idea's title keeps beside it. */
export const IDEA_BRIEF_MAX = 2000

// ponytail: the newest 30 ideas and 60 post titles; paginate if the list outgrows them.
const LIST_LIMIT = 30
const RECENT_POSTS = 60

export interface Idea {
  id: string
  title: string
  pillarId: string | null
  /** The slide-by-slide script written from the idea, once the owner asked for one. */
  script: ScriptSlide[] | null
  /** The Boost FYP trend (trend_ideas) it was made from: Buat opens it in Boost mode. */
  /** The trend a Boost FYP idea was made from; absent or null for other ideas. */
  trendId?: string | null
  /** The picture the owner attached for it, read by the script writer and used in its images. */
  attachment?: IdeaAttachment | null
}

interface IdeaRow {
  id: string
  title: string
  pillar_id: string | null
  script: unknown
  trend_id: string | null
  attachment: unknown
}

const IDEA_COLUMNS = 'id, title, pillar_id, script, trend_id, attachment'

/** A stored script that no longer passes the checks is dropped rather than failing the page. */
const toIdea = (row: IdeaRow): Idea => {
  const parsed = row.script === null ? null : parseScript(row.script)
  return { id: row.id, title: row.title, pillarId: row.pillar_id, script: parsed && 'script' in parsed ? parsed.script : null, trendId: row.trend_id ?? null, attachment: readIdeaAttachment(row.attachment) }
}

/** The account's ideas, newest first. */
export async function listIdeas(userId: string, accountId: string): Promise<Idea[]> {
  const rows = unwrap(
    await db()
      .from('content_ideas')
      .select(IDEA_COLUMNS)
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .order('created_at', { ascending: false })
      .limit(LIST_LIMIT),
  ) as IdeaRow[]
  return rows.map(toIdea)
}

export async function getIdea(userId: string, id: string): Promise<Idea | null> {
  const row = unwrap(
    await db().from('content_ideas').select(IDEA_COLUMNS).eq('id', id).eq('user_id', userId).maybeSingle(),
  ) as IdeaRow | null
  return row ? toIdea(row) : null
}

/** An idea only when it belongs to the Instagram account whose chat is open. */
export async function getAccountIdea(userId: string, accountId: string, id: string): Promise<Idea | null> {
  const row = unwrap(
    await db()
      .from('content_ideas')
      .select(IDEA_COLUMNS)
      .eq('id', id)
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .maybeSingle(),
  ) as IdeaRow | null
  return row ? toIdea(row) : null
}

export async function addIdeas(userId: string, accountId: string, ideas: SuggestedIdea[]): Promise<void> {
  unwrap(
    await db()
      .from('content_ideas')
      .insert(ideas.map((idea) => ({
        user_id: userId, account_id: accountId, title: idea.title, pillar_id: idea.pillarId, script: idea.script ?? null,
        brief: idea.brief ?? null,
      }))),
  )
}

/** One idea, for Mimo, which writes its script next. Returns its id. */
export async function addIdea(userId: string, accountId: string, idea: SuggestedIdea, attachment: IdeaAttachment | null = null): Promise<string> {
  const row = unwrap(
    await db()
      .from('content_ideas')
      .insert({ user_id: userId, account_id: accountId, title: idea.title, pillar_id: idea.pillarId, ...(attachment ? { attachment } : {}) })
      .select('id')
      .single(),
  ) as { id: string }
  return row.id
}

/**
 * An idea with a known id, for Mimo's approved bulk plan: starting the plan again (a retry, a second click) finds the
 * same idea instead of adding another. Callers look for the plan item's job first, so an idea already used up by its
 * post is not made again.
 */
export async function ensureIdea(userId: string, accountId: string, id: string, idea: SuggestedIdea, brief = '', attachment: IdeaAttachment | null = null): Promise<void> {
  unwrap(
    await db()
      .from('content_ideas')
      .upsert({ id, user_id: userId, account_id: accountId, title: idea.title, pillar_id: idea.pillarId, ...(brief ? { brief } : {}), ...(attachment ? { attachment } : {}) },
        { onConflict: 'id', ignoreDuplicates: true }),
  )
}

/** Stores the idea's script; false when the idea is gone (used up by a post, or deleted). */
export async function saveIdeaScript(userId: string, id: string, script: ScriptSlide[]): Promise<boolean> {
  const rows = unwrap(
    await db().from('content_ideas').update({ script }).eq('id', id).eq('user_id', userId).select('id'),
  ) as { id: string }[]
  return rows.length > 0
}

/** Account-pinned form for Mimo's long-running new-script request. */
export async function saveAccountIdeaScript(
  userId: string,
  accountId: string,
  id: string,
  script: ScriptSlide[],
): Promise<boolean> {
  const rows = unwrap(
    await db()
      .from('content_ideas')
      .update({ script })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .select('id'),
  ) as { id: string }[]
  return rows.length > 0
}

/** Mimo's revision, constrained to the Instagram account whose chat is open. */
export async function reviseAccountIdea(
  userId: string,
  accountId: string,
  id: string,
  title: string,
  script: ScriptSlide[],
): Promise<boolean> {
  const rows = unwrap(
    await db()
      .from('content_ideas')
      .update({ title, script })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .select('id'),
  ) as { id: string }[]
  return rows.length > 0
}

const ideaPicture = async (userId: string, id: string): Promise<string | null> =>
  readIdeaAttachment((unwrap(await db().from('content_ideas').select('attachment').eq('id', id).eq('user_id', userId).maybeSingle()) as { attachment: unknown } | null)?.attachment)?.path ?? null

const dropPicture = (userId: string, path: string | null) =>
  path ? removeUnusedAttachment(userId, path).catch((error: unknown) => console.error('[ide] lampiran gagal dibersihkan:', describeError(error))) : undefined

/** The picture of an idea: another one, another role, or none. A file nothing else uses goes with it. */
export async function setIdeaAttachment(userId: string, id: string, attachment: IdeaAttachment | null): Promise<void> {
  const before = await ideaPicture(userId, id)
  unwrap(await db().from('content_ideas').update({ attachment }).eq('id', id).eq('user_id', userId))
  if (before !== attachment?.path) await dropPicture(userId, before)
}

export async function deleteIdea(userId: string, id: string): Promise<void> {
  const picture = await ideaPicture(userId, id)
  unwrap(await db().from('content_ideas').delete().eq('id', id).eq('user_id', userId))
  await dropPicture(userId, picture)
}

/** Account-pinned cleanup for a Mimo idea whose script failed. */
export async function deleteAccountIdea(userId: string, accountId: string, id: string): Promise<void> {
  const picture = await ideaPicture(userId, id)
  unwrap(
    await db().from('content_ideas').delete().eq('id', id).eq('user_id', userId).eq('account_id', accountId),
  )
  await dropPicture(userId, picture)
}

/** What the idea prompt must not repeat: the ideas still open and the newest posts' titles. */
export async function recentTitles(userId: string, accountId: string): Promise<string[]> {
  const [ideas, posts] = await Promise.all([
    listIdeas(userId, accountId),
    db()
      .from('posts')
      .select('title')
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .neq('title', '')
      .order('created_at', { ascending: false })
      .limit(RECENT_POSTS),
  ])
  const titles = (unwrap(posts) as { title: string }[]).map((post) => post.title)
  return [...ideas.map((idea) => idea.title), ...titles]
}

/** An idea written from outside facts (a news story, a sales moment): the script writer reads `brief` with it. */
export async function addBriefedIdea(userId: string, accountId: string, title: string, brief: string, trendId: string | null = null, attachment: IdeaAttachment | null = null): Promise<string> {
  const row = unwrap(
    await db()
      .from('content_ideas')
      .insert({ user_id: userId, account_id: accountId, title, brief, ...(trendId ? { trend_id: trendId } : {}), ...(attachment ? { attachment } : {}) })
      .select('id')
      .single(),
  ) as { id: string }
  return row.id
}

/**
 * The facts an idea came with, or '' for an idea the owner or Cari ide wrote. Best effort: the script is still written
 * from the idea alone when the facts can't be read.
 */
export async function getIdeaBrief(userId: string, id: string): Promise<string> {
  const { data, error } = await db().from('content_ideas').select('brief').eq('id', id).eq('user_id', userId).maybeSingle()
  if (error) {
    console.error('[ide] brief ide gagal dibaca, lanjut tanpa:', error.message)
    return ''
  }
  return (data as { brief: string | null } | null)?.brief ?? ''
}
