import 'server-only'
import { randomUUID } from 'node:crypto'
import type { AccountScope } from '../auth'
import { db, unwrap } from '../supabase'
import { answered, VideoError } from './error'
import { DAILY_LIMITS, isVideoError, JOB_STEPS, type JobKind, type JobStatus, type JobStep, type VideoJob } from './options'

/** The queue of the video editor (video_jobs), for the site and the worker. What a job does is in job-runner.ts. */

export interface VideoJobRow {
  id: string
  user_id: string
  account_id: string
  kind: JobKind
  status: JobStatus
  project_id: string | null
  asset_id: string | null
  payload: Record<string, unknown>
  result: unknown
  step: string
  progress: number
  error_code: string | null
  attempts: number
  lease: string
  created_at: string
}
const COLUMNS = 'id, kind, status, project_id, asset_id, result, step, progress, error_code, created_at'

export const toVideoJob = (row: Pick<VideoJobRow, 'id' | 'kind' | 'status' | 'project_id' | 'asset_id' | 'result' | 'step' | 'progress' | 'error_code' | 'created_at'>): VideoJob => ({
  id: row.id, kind: row.kind, status: row.status, step: JOB_STEPS.find((step): step is JobStep => step === row.step) ?? '', progress: row.progress,
  error: row.status !== 'failed' ? null : isVideoError(row.error_code) ? row.error_code : 'server',
  projectId: row.project_id, assetId: row.asset_id, result: row.result, createdAt: row.created_at,
})

/** The day's limit of this kind of work. The test site may have more (`VIDEO_DAILY_LIMIT`), so that testing isn't held up; it is never less. */
export const dailyLimit = (kind: JobKind, limit = DAILY_LIMITS[kind]): number => Math.max(limit, Number(process.env.VIDEO_DAILY_LIMIT) || 0)

/** The new job's id; the project's or file's own job when that work already waits or runs. */
export async function enqueueVideoJob({ userId, accountId }: AccountScope, job: { kind: JobKind; projectId?: string; assetId?: string; payload?: object }, limit = dailyLimit(job.kind)): Promise<string> {
  const id = randomUUID()
  const answer = answered(await db().rpc('enqueue_video_job', {
    p_id: id, p_user_id: userId, p_account_id: accountId, p_kind: job.kind, p_project_id: job.projectId ?? null, p_asset_id: job.assetId ?? null,
    p_payload: job.payload ?? {}, p_daily_limit: limit,
  })) as 'queued' | 'busy'
  if (answer === 'queued') return id
  const open = db().from('video_jobs').select('id').eq('user_id', userId).eq('kind', job.kind).in('status', ['pending', 'running'])
  const rows = unwrap(await (job.projectId ? open.eq('project_id', job.projectId) : open.eq('asset_id', job.assetId ?? '')).limit(1)) as { id: string }[]
  if (!rows[0]) throw new VideoError('busy')
  return rows[0].id
}

export async function getVideoJob(userId: string, id: string): Promise<VideoJob | null> {
  const row = unwrap(await db().from('video_jobs').select(COLUMNS).eq('id', id).eq('user_id', userId).maybeSingle()) as VideoJobRow | null
  return row && toVideoJob(row)
}

/** The newest job of each kind that made or renders these projects. */
export async function projectJobs(userId: string, projectIds: readonly string[]): Promise<VideoJob[]> {
  if (!projectIds.length) return []
  const rows = unwrap(await db().from('video_jobs').select(COLUMNS).eq('user_id', userId).in('project_id', [...projectIds]).in('kind', ['reel', 'render'])
    .order('created_at', { ascending: false }).limit(1000)) as VideoJobRow[]
  const newest = new Map<string, VideoJobRow>()
  for (const row of rows) if (!newest.has(`${row.project_id}:${row.kind}`)) newest.set(`${row.project_id}:${row.kind}`, row)
  return [...newest.values()].map(toVideoJob)
}

/** Starts a failed or cancelled job again; its credits are held anew when it runs. A story that got its Reels meanwhile isn't paid for twice. */
export async function retryVideoJob(userId: string, id: string): Promise<void> {
  const job = unwrap(await db().from('video_jobs').select('kind, account_id, payload').eq('id', id).eq('user_id', userId).maybeSingle()) as Pick<VideoJobRow, 'kind' | 'account_id' | 'payload'> | null
  if (job?.kind === 'reel' && (await openReelProject({ userId, accountId: job.account_id }, String(job.payload.trendId)))) throw new VideoError('reel_exists')
  if (answered(await db().rpc('retry_video_job', { p_user_id: userId, p_id: id })) === 'busy') throw new VideoError('reel_running')
}

/** The newest project whose Reels of this story waits, runs or is ready: a second press, in this tab or another, opens it instead of paying twice. */
export async function openReelProject({ userId, accountId }: AccountScope, trendId: string): Promise<string | null> {
  const rows = unwrap(await db().from('video_jobs').select('project_id').eq('user_id', userId).eq('account_id', accountId).eq('kind', 'reel')
    .in('status', ['pending', 'running', 'ready']).eq('payload->>trendId', trendId).not('project_id', 'is', null)
    .order('created_at', { ascending: false }).limit(1)) as { project_id: string }[]
  return rows[0]?.project_id ?? null
}

export async function cancelVideoJob(userId: string, id: string): Promise<boolean> {
  return answered(await db().rpc('cancel_video_job', { p_user_id: userId, p_id: id })) as boolean
}

export async function claimVideoJob(kinds: readonly JobKind[]): Promise<VideoJobRow | null> {
  const rows = unwrap(await db().rpc('claim_video_job', { p_kinds: [...kinds] })) as VideoJobRow[] | null
  return rows?.[0] ?? null
}

/** False when the job was cancelled or taken over meanwhile. */
export async function settleVideoJob(job: Pick<VideoJobRow, 'id' | 'lease'>, status: 'ready' | 'failed' | 'pending', values: { error?: string; result?: unknown; next?: Date } = {}): Promise<boolean> {
  return answered(await db().rpc('settle_video_job', {
    p_id: job.id, p_lease: job.lease, p_status: status, p_error: values.error ?? null, p_result: values.result ?? null, p_next: values.next?.toISOString() ?? null,
  })) as boolean
}

/** A change by the attempt that holds the job. */
export async function updateVideoJob(job: Pick<VideoJobRow, 'id' | 'lease'>, values: Record<string, unknown>): Promise<void> {
  unwrap(await db().from('video_jobs').update(values).eq('id', job.id).eq('lease', job.lease).select('id'))
}

export async function videoJobActive(id: string, lease: string): Promise<boolean> {
  return Boolean(unwrap(await db().from('video_jobs').select('id').eq('id', id).eq('lease', lease).eq('status', 'running').maybeSingle()))
}
