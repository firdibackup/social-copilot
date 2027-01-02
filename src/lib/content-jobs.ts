import 'server-only'
import type { ContentLanguage, Locale } from './ai-language'
import { PICTURE_UNREADABLE, type AttachmentRole } from './attachment-options'
import { getContentLanguage } from './brand'
import { truncate } from './brand-options'
import { IDEA_MAX_LENGTH } from './content-ai'
import type { ContentRequest } from './content-options'
import type { TextDensity } from './density-options'
import type { DesignStyleId } from './design-styles'
import { addBriefedIdea, IDEA_BRIEF_MAX } from './ideas'
import type { ScriptSlide } from './script-options'
import type { TemplateJobRequest } from './template-job-options'
import { hasStorageRoom, StorageFullError } from './storage-quota'
import { db, unwrap } from './supabase'

export interface ContentJob {
  post_id: string
  user_id: string
  account_id: string
  idea_id: string | null
  kind: 'script' | 'content'
  status: 'pending' | 'running' | 'ready' | 'failed' | 'cancelled'
  error: string | null
  lease: string | null
  payload: {
    /** Captured at enqueue time; workers never access request cookies. */
    language?: ContentLanguage
    density?: TextDensity
    request?: ContentRequest & { language?: ContentLanguage }
    script?: ScriptSlide[] | null
    attachmentPath?: string | null
    /** What the attachment is for. Null while nobody chose: the planner decides from the picture. */
    attachmentRole?: AttachmentRole | null
    /** A script's direction from Mimo's approved bulk plan. */
    brief?: string
    /** An existing script to fit into this many slides, as the owner's text: the slide count picked in the composer. */
    resize?: { slides: number; text: string }
    /** A script that goes straight on to its caption and images once written (finish_script_job), with this request. */
    auto?: { request: ContentRequest & { language?: ContentLanguage } }
    /** Template Carousely: the worker's template loop makes the post (claim_template_job), not the Desain AI loop. */
    template?: TemplateJobRequest
    /** The credit reservation that paid for the post (post-charge.ts). */
    charge?: string
    /** What a finished template job left for the editor to say. */
    result?: { emptyPhotos: number; opinionSlide?: number; coverPhotos?: string[] }
  }
}

export const jobWorking = (job: ContentJob | null) => job?.status === 'pending' || job?.status === 'running'

export async function getContentJob(userId: string, postId: string): Promise<ContentJob | null> {
  return unwrap(await db().from('content_jobs').select('*').eq('user_id', userId).eq('post_id', postId).maybeSingle())
}

/** The palette picked in Buat for the post a job made, so its slides and later edits keep it; undefined for the brand's. */
export const jobPalette = (job: ContentJob | null): string | undefined =>
  job?.payload.request?.palette ?? (job?.payload.template?.original ? undefined : job?.payload.template?.palette)

/**
 * The post's palette, style and content language, read from the job that made it (a post made by hand has none): its
 * slides and later edits keep the palette, its slides the design style, and a pola slide's swipe button the language.
 */
export async function postLook(userId: string, postId: string): Promise<{ palette?: string; original?: boolean; style?: DesignStyleId; language?: ContentLanguage }> {
  const job = await getContentJob(userId, postId)
  return {
    palette: jobPalette(job),
    ...(job?.payload.request?.original ? { original: true } : {}),
    ...(job?.payload.request?.style ? { style: job.payload.request.style } : {}),
    language: job?.payload.language ?? job?.payload.request?.language,
  }
}

/** The job a request made, found by its request key; for a request that may run twice. */
export async function getContentJobByKey(userId: string, accountId: string, requestKey: string): Promise<ContentJob | null> {
  return unwrap(await db().from('content_jobs').select('*').eq('user_id', userId).eq('account_id', accountId)
    .eq('request_key', requestKey).maybeSingle())
}

export async function enqueueContentJob(userId: string, accountId: string, requestKey: string, ideaId: string | null,
  kind: ContentJob['kind'], payload: ContentJob['payload'], display: Locale = 'id'): Promise<string> {
  // The brand's content language (Brand › Bahasa konten), or the language the owner reads the app in (`display`).
  const language = payload.language ?? (await getContentLanguage(userId, accountId, display))
  // finish_script_job rebuilds payload from auto.request. Keep language there too so the atomic
  // script -> content transition preserves it without a schema or stored-procedure migration.
  payload = {
    ...payload,
    language,
    ...(payload.request ? { request: { ...payload.request, language } } : {}),
    ...(payload.auto ? { auto: { ...payload.auto, request: { ...payload.auto.request, language } } } : {}),
  }
  const createsImages = kind === 'content' || (kind === 'script' && payload.auto !== undefined)
  if (createsImages && !(await hasStorageRoom(userId))) throw new StorageFullError()
  return unwrap(await db().rpc('enqueue_content_job', {
    p_user_id: userId, p_account_id: accountId, p_request_key: requestKey, p_idea_id: ideaId, p_kind: kind, p_payload: payload,
  })) as string
}

export async function claimContentJob(): Promise<ContentJob | null> {
  const rows = unwrap(await db().rpc('claim_content_job')) as ContentJob[]
  return rows[0] ?? null
}

export async function claimTemplateJob(): Promise<ContentJob | null> {
  const rows = unwrap(await db().rpc('claim_template_job')) as ContentJob[]
  return rows[0] ?? null
}

export async function failContentJob(job: ContentJob, message: string): Promise<void> {
  const backToTopic = job.kind === 'content' && message === PICTURE_UNREADABLE ? await topicOf(job) : {}
  unwrap(await db().from('content_jobs').update({ status: 'failed', error: message, lease: null, ...backToTopic })
    .eq('post_id', job.post_id).eq('lease', job.lease).eq('status', 'running'))
}

/**
 * A carousel whose attached picture can't be read stands where a script of it would: at its topic, with the picture
 * beside it to be swapped, also after a reload.
 */
export async function topicOf({ user_id, account_id, idea_id, payload }: ContentJob): Promise<Partial<ContentJob>> {
  const { language, density, request, attachmentPath, attachmentRole } = payload
  const topic = request?.topic ?? ''
  const title = truncate(topic.split('\n', 1)[0].trim(), IDEA_MAX_LENGTH)
  const ideaId = idea_id ?? await addBriefedIdea(user_id, account_id, title, title === topic ? '' : truncate(topic, IDEA_BRIEF_MAX), null,
    attachmentPath ? { path: attachmentPath, role: attachmentRole ?? null } : null)
  return { kind: 'script', idea_id: ideaId, payload: { language, density } }
}

/** A script that failed or was stopped no longer holds its idea's carousel back: made in one go, it writes its own. */
export async function releaseFailedScript(userId: string, accountId: string, ideaId: string): Promise<void> {
  unwrap(await db().from('content_jobs').update({ status: 'ready', error: null })
    .eq('user_id', userId).eq('account_id', accountId).eq('idea_id', ideaId).eq('kind', 'script').in('status', ['failed', 'cancelled']))
}
