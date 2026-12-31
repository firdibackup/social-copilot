import 'server-only'
import type { AccountScope } from '../auth'
import { describeError } from '../errors'
import { freePublishProblem } from '../free-publish'
import { PlatformError, setPostPlatforms } from '../post-threads'
import { removePostTikTok, savePostTikTok } from '../post-tiktok'
import { PostLockedError, schedulePost } from '../posts'
import { db, unwrap } from '../supabase'
import { readTikTokOptions, type TikTokOptions } from '../tiktok-options'
import { VideoError } from './error'
import { isVideoError, type JobStatus, type PostTargets, type VideoErrorCode } from './options'
import { saveReelPost } from './reel-post'
import { mayPublishReels } from './reel-publish'
import { signVideoPaths } from './storage'

/**
 * A post the owner planned before its video was made. The plan waits on the render job (`payload.post`) and becomes a
 * post once the file is there, so the publishing worker never meets a post without a video. What came of it is the
 * job's `result`: `{ postId }`, `{ postError }`, or nothing while it still has to be made.
 */
export interface PostPlanned extends PostTargets {
  caption: string
  /** UTC. Null for a draft, and while `now`. */
  at: string | null
  /** As soon as the video is made. */
  now: boolean
}

export function readPlan(value: unknown): PostPlanned | null {
  if (!value || typeof value !== 'object') return null
  const { caption, at, now, instagram, story, threads, tiktok } = value as Record<string, unknown>
  if (typeof caption !== 'string') return null
  return {
    caption, now: now === true, at: typeof at === 'string' && Number.isFinite(Date.parse(at)) ? at : null,
    instagram: instagram === true, story: story === true, threads: threads === true, tiktok: readTikTokOptions(tiktok) as TikTokOptions | null,
  }
}

/** The project's last render as a post on the platforms of the plan, on the schedule when it has a time. */
export async function placeReelPost(scope: AccountScope, projectId: string, plan: PostPlanned, now = new Date()): Promise<string> {
  const { userId } = scope
  const postId = await saveReelPost(scope, projectId, plan.caption)
  try {
    await setPostPlatforms(userId, postId, plan.instagram, plan.threads, plan.instagram && plan.story)
  } catch (error) {
    throw error instanceof PlatformError ? new VideoError('platform_locked') : error
  }
  if (plan.tiktok) {
    if (await savePostTikTok(userId, postId, plan.tiktok, false)) throw new VideoError('platform_locked')
  } else await removePostTikTok(userId, postId)
  if (plan.now || plan.at) {
    if (plan.instagram && await freePublishProblem(userId, postId)) throw new VideoError('trial')
    // A time that passed while the video was made goes out at once.
    await schedulePost(userId, postId, plan.now || !plan.at ? now : new Date(plan.at))
  }
  return postId
}

interface PlannedJob { id: string; user_id: string; account_id: string; project_id: string; finished_at: string | null; plan: unknown }

const GIVE_UP_MS = 10 * 60_000

async function placeJob(job: PlannedJob): Promise<void> {
  const plan = readPlan(job.plan)
  if (!plan) return
  const scope = { userId: job.user_id, accountId: job.account_id }
  const settle = async (result: { postId: string } | { postError: VideoErrorCode }) => {
    unwrap(await db().from('video_jobs').update({ result }).eq('id', job.id).eq('user_id', job.user_id).is('result', null).select('id'))
  }
  try {
    // The switch may have been turned since the owner pressed Jadwalkan.
    if (plan.instagram && (plan.now || plan.at) && !(await mayPublishReels(scope.userId))) throw new VideoError('publish_closed')
    await settle({ postId: await placeReelPost(scope, job.project_id, plan) })
  } catch (error) {
    console.error('[video] posting yang direncanakan gagal dibuat:', describeError(error))
    if (error instanceof VideoError) await settle({ postError: error.code })
    else if (error instanceof PostLockedError) await settle({ postError: 'post_locked' })
    // Anything else is tried again by placeLeftPlans(), for a while.
    else if (Date.now() - Date.parse(job.finished_at ?? '') > GIVE_UP_MS) await settle({ postError: 'server' })
  }
}

const PLANNED = 'id, user_id, account_id, project_id, finished_at, plan:payload->post'
const waiting = () => db().from('video_jobs').select(PLANNED).eq('kind', 'render').eq('status', 'ready').is('result', null)
  .not('payload->post', 'is', null).not('project_id', 'is', null)

/** The post of a render that was just stored, when the owner planned one. */
export async function placePlannedPost(jobId: string): Promise<void> {
  const job = unwrap(await waiting().eq('id', jobId).maybeSingle()) as unknown as PlannedJob | null
  if (job) await placeJob(job)
}

/** The plans whose post wasn't made, because the worker stopped in between or a service was away. */
export async function placeLeftPlans(now = Date.now()): Promise<void> {
  const jobs = unwrap(await waiting().lt('finished_at', new Date(now - 60_000).toISOString()).order('finished_at').limit(20)) as unknown as PlannedJob[]
  for (const job of jobs) await placeJob(job)
}

/** Puts the plan on a render of this project that already waits or runs; its id, or null when there is none. */
export async function planOnOpenRender(userId: string, projectId: string, plan: PostPlanned): Promise<string | null> {
  const row = unwrap(await db().from('video_jobs').select('id, payload').eq('user_id', userId).eq('project_id', projectId).eq('kind', 'render')
    .in('status', ['pending', 'running']).maybeSingle()) as { id: string; payload: Record<string, unknown> } | null
  if (!row) return null
  const saved = unwrap(await db().from('video_jobs').update({ payload: { ...row.payload, post: plan } }).eq('id', row.id).eq('user_id', userId)
    .in('status', ['pending', 'running']).select('id')) as { id: string }[]
  return saved[0]?.id ?? null
}

/** A plan that failed leaves the calendar: the owner dropped it, or scheduled the finished video anew. A finished export stays one, with its price. */
export async function dropFailedPlans(userId: string, by: { jobId: string } | { projectId: string }): Promise<boolean> {
  const failed = (values: object) => {
    const query = db().from('video_jobs').update(values).eq('user_id', userId).eq('kind', 'render').not('payload->post', 'is', null)
    return 'jobId' in by ? query.eq('id', by.jobId) : query.eq('project_id', by.projectId)
  }
  const [broken, unplaced] = await Promise.all([
    failed({ status: 'cancelled' }).eq('status', 'failed').select('id'),
    failed({ result: { dropped: true } }).eq('status', 'ready').not('result->postError', 'is', null).select('id'),
  ])
  return unwrap(broken).length + unwrap(unplaced).length > 0
}

interface PlanResult { postId?: string; postError?: string; dropped?: boolean }
const isClosed = (status: JobStatus, result: PlanResult | null) => status === 'cancelled' || Boolean(result?.postId || result?.dropped)

/** The plan of the project's newest render, while no post came of it: what the dialog starts with after a failure. */
export async function openPlan(userId: string, projectId: string): Promise<PostPlanned | null> {
  const [row] = unwrap(await db().from('video_jobs').select('status, result, plan:payload->post').eq('user_id', userId).eq('project_id', projectId).eq('kind', 'render')
    .order('created_at', { ascending: false }).limit(1)) as unknown as { status: JobStatus; result: PlanResult | null; plan: unknown }[]
  return !row || isClosed(row.status, row.result) ? null : readPlan(row.plan)
}

/** A planned post as the calendar shows it, before it is a post. */
export interface PlannedReel {
  jobId: string
  projectId: string
  title: string
  caption: string
  coverUrl: string | null
  /** When it goes out, in UTC; the moment it was planned for one that goes out at once. Null for a draft. */
  at: string | null
  now: boolean
  state: 'waiting' | 'making' | 'placing' | 'failed'
  progress: number
  error: VideoErrorCode | null
  platforms: { instagram: boolean; threads: boolean; tiktok: boolean }
  /** Earlier posts of this video that aren't out: this plan takes their place. */
  postIds: string[]
}

interface PlannedRow {
  id: string; project_id: string; status: JobStatus; progress: number; error_code: string | null; created_at: string
  result: PlanResult | null
  plan: unknown
  video_projects: { title: string; render: { coverPath?: string } | null; cover: { path?: string } | null } | null
}

const STATES = { pending: 'waiting', running: 'making', ready: 'placing', failed: 'failed', cancelled: 'failed' } as const

/** The account's planned posts whose video is being made, or didn't work out, soonest first. */
export async function listPlannedReels({ userId, accountId }: AccountScope, now = Date.now()): Promise<PlannedReel[]> {
  const rows = unwrap(await db().from('video_jobs')
    .select('id, project_id, status, progress, error_code, created_at, result, plan:payload->post, video_projects(title, render, cover)')
    .eq('user_id', userId).eq('account_id', accountId).eq('kind', 'render').not('project_id', 'is', null)
    .gte('created_at', new Date(now - 14 * 86_400_000).toISOString()).order('created_at', { ascending: false }).limit(200)) as unknown as PlannedRow[]
  const newest = new Map<string, PlannedRow>()
  for (const row of rows) if (!newest.has(row.project_id)) newest.set(row.project_id, row)
  const open = [...newest.values()].flatMap((row) => {
    const plan = isClosed(row.status, row.result) ? null : readPlan(row.plan)
    return plan ? [{ row, plan }] : []
  })
  if (!open.length) return []
  const pathOf = ({ video_projects: project }: PlannedRow) => project?.cover?.path ?? project?.render?.coverPath
  const [covers, posts] = await Promise.all([
    signVideoPaths(open.map(({ row }) => pathOf(row))),
    db().from('post_videos').select('post_id, project_id, posts!inner(status)').eq('user_id', userId).in('project_id', open.map(({ row }) => row.project_id))
      .in('posts.status', ['draft', 'scheduled', 'failed']).then((answer) => unwrap(answer) as unknown as { post_id: string; project_id: string }[]),
  ])
  return open.map(({ row, plan }): PlannedReel => {
    const error = row.status === 'failed' ? row.error_code ?? 'server' : row.result?.postError
    return {
      jobId: row.id, projectId: row.project_id, title: row.video_projects?.title ?? '', caption: plan.caption, coverUrl: covers.get(pathOf(row) ?? '') ?? null,
      at: plan.now ? row.created_at : plan.at, now: plan.now, state: error ? 'failed' : STATES[row.status], progress: row.progress,
      error: !error ? null : isVideoError(error) ? error : 'server',
      platforms: { instagram: plan.instagram, threads: plan.threads, tiktok: Boolean(plan.tiktok) },
      postIds: posts.flatMap((post) => post.project_id === row.project_id ? [post.post_id] : []),
    }
  }).toSorted((a, b) => (a.at ?? '9').localeCompare(b.at ?? '9'))
}
