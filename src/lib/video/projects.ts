import 'server-only'
import type { AccountScope } from '../auth'
import { describeError } from '../errors'
import type { PostStatus } from '../post-status'
import { db, unwrap } from '../supabase'
import { assetIdOf, type VideoDoc } from './doc'
import { isCurrent } from './doc-key'
import { answered, VideoError } from './error'
import { projectJobs, reelDraft } from './jobs'
import { videoMediaByIds } from './media'
import type { CoverChoice, ProjectPost, ReelScene, VideoCover, VideoProjectDetail, VideoProjectSummary, VideoRender } from './options'
import { removeVideoFiles, signVideoPaths } from './storage'
import { everyTracks } from './nested'
import { docAssetIds, docDurationMs } from './timeline'
import { parseVideoDoc } from './validate'

/** What a render leaves on its project. */
export interface StoredRender { path: string; coverPath: string; durationMs: number; width: number; height: number; bytes: number; revision: number; docKey?: string }
/** The cover the owner made, or the one a new Reels got. */
export interface StoredCover extends CoverChoice { path: string; by: VideoCover['by'] }
export interface ProjectSource { trendId: string; title: string; url: string; source: string }

interface ProjectRow {
  id: string
  title: string
  doc: unknown
  revision: number
  source: ProjectSource | null
  script: ReelScene[] | null
  caption: string
  render: StoredRender | null
  cover: StoredCover | null
  rendered_at: string | null
  updated_at: string
}
const COLUMNS = 'id, title, doc, revision, source, script, caption, render, cover, rendered_at, updated_at'
const TITLE_MAX = 120
export const cleanTitle = (title: string) => title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX)

const owned = ({ userId, accountId }: AccountScope) => db().from('video_projects').select(COLUMNS).eq('user_id', userId).eq('account_id', accountId)

/** The post of each project: one that still goes out, else the newest. */
async function projectPosts(userId: string, ids: readonly string[]): Promise<Map<string, ProjectPost>> {
  if (!ids.length) return new Map()
  const rows = unwrap(await db().from('post_videos').select('project_id, posts!inner(id, status, scheduled_at)').eq('user_id', userId).in('project_id', [...ids])
    .order('created_at', { ascending: true })) as unknown as { project_id: string; posts: { id: string; status: PostStatus; scheduled_at: string | null } }[]
  const waits = ({ posts }: (typeof rows)[number]) => posts.status === 'scheduled' || posts.status === 'publishing'
  return new Map(rows.toSorted((a, b) => Number(waits(a)) - Number(waits(b)))
    .map(({ project_id, posts }) => [project_id, { id: posts.id, status: posts.status, scheduledAt: posts.scheduled_at }]))
}

/** Also of a project whose document can't be read: that one can still be on the schedule. */
export async function getProjectPost(scope: AccountScope, id: string): Promise<ProjectPost | null> {
  await projectRow(scope, id)
  return (await projectPosts(scope.userId, [id])).get(id) ?? null
}

const coverPathOf = (row: ProjectRow) => row.cover?.path ?? row.render?.coverPath

/** The project's own cover, else that of the last render, else the picture of the first clip. */
export async function listVideoProjects(scope: AccountScope): Promise<VideoProjectSummary[]> {
  const rows = unwrap(await owned(scope).order('updated_at', { ascending: false }).limit(200)) as ProjectRow[]
  // One project that can't be read stays in the list, to be deleted, and never takes the others along.
  const docs = rows.map(readDoc)
  const first = docs.map((doc) => (doc ? everyTracks(doc) : []).flatMap(({ clips }) => clips).map(({ media }) => assetIdOf(media)).find(Boolean))
  const [covers, media, jobs, posts] = await Promise.all([
    signVideoPaths(rows.map(coverPathOf)),
    videoMediaByIds(scope.userId, [...new Set(first.filter((id, index): id is string => Boolean(id) && !coverPathOf(rows[index])))]),
    projectJobs(scope.userId, rows.map((row) => row.id)),
    projectPosts(scope.userId, rows.map((row) => row.id)),
  ])
  const posters = new Map(media.map((item) => [item.id, item.posterUrl ?? (item.kind === 'image' ? item.url : null)]))
  return rows.map((row, index) => ({
    id: row.id, title: row.title, ratio: docs[index]?.ratio ?? '9:16', durationMs: docs[index] ? docDurationMs(docs[index]) : 0,
    coverUrl: covers.get(coverPathOf(row) ?? '') ?? posters.get(first[index] ?? '') ?? null, updatedAt: row.updated_at,
    // Newest first; a job that finished has nothing left to say in the list.
    job: jobs.filter((job) => job.projectId === row.id && job.status !== 'ready' && job.status !== 'cancelled')
      .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null,
    toApprove: !docs[index]?.clips.length && jobs.some((job) => job.projectId === row.id && job.kind === 'script' && job.status === 'ready'),
    file: !row.render ? 'none' as const : docs[index] && isCurrent(row.render, { revision: row.revision, doc: docs[index] }) ? 'ready' as const : 'stale' as const,
    post: posts.get(row.id) ?? null,
  }))
}

async function projectRow(scope: AccountScope, id: string): Promise<ProjectRow> {
  const row = unwrap(await owned(scope).eq('id', id).maybeSingle()) as ProjectRow | null
  if (!row) throw new VideoError('project_missing')
  return row
}

function readDoc(row: ProjectRow): VideoDoc | null {
  try {
    return parseVideoDoc(row.doc)
  } catch (error) {
    console.error('[video] dokumen proyek', row.id, 'tidak terbaca:', describeError(error))
    return null
  }
}

export async function loadVideoProject(scope: AccountScope, id: string): Promise<ProjectRow & { doc: VideoDoc }> {
  const row = await projectRow(scope, id)
  const doc = readDoc(row)
  if (!doc) throw new VideoError('project_broken')
  return { ...row, doc }
}

async function toRender(row: ProjectRow): Promise<VideoRender | null> {
  if (!row.render) return null
  const { path, coverPath, ...facts } = row.render
  const urls = await signVideoPaths([path, coverPath])
  const url = urls.get(path)
  return url ? { ...facts, url, coverUrl: urls.get(coverPath) ?? '', renderedAt: row.rendered_at ?? row.updated_at } : null
}

async function toCover({ cover }: ProjectRow): Promise<VideoCover | null> {
  if (!cover) return null
  const { path, ...facts } = cover
  const url = (await signVideoPaths([path])).get(path)
  return url ? { ...facts, url } : null
}

export async function getVideoProject(scope: AccountScope, id: string): Promise<VideoProjectDetail> {
  const row = await loadVideoProject(scope, id)
  const shown = [...new Set([...docAssetIds(row.doc), ...(row.cover?.picture ? [row.cover.picture.assetId] : [])])]
  const [media, jobs, draft, render, cover] = await Promise.all([videoMediaByIds(scope.userId, shown), projectJobs(scope.userId, [id]), reelDraft(scope.userId, id), toRender(row), toCover(row)])
  return {
    id, title: row.title, doc: row.doc, revision: row.revision, caption: row.caption, script: row.script ?? [],
    source: row.source && { title: row.source.title, url: row.source.url, source: row.source.source }, render, cover, jobs, draft: draft?.draft ?? null, media,
  }
}

export async function createVideoProject({ userId, accountId }: AccountScope, project: { title: string; doc: VideoDoc; source?: ProjectSource | null; script?: ReelScene[] | null; caption?: string }): Promise<string> {
  return answered(await db().rpc('create_video_project', {
    p_user_id: userId, p_account_id: accountId, p_title: cleanTitle(project.title) || 'Video', p_doc: project.doc, p_media: docAssetIds(project.doc),
    p_source: project.source ?? null, p_script: project.script ?? null, p_caption: project.caption ?? '',
  })) as string
}

/** The new revision, or null when another tab saved since `revision`: nothing is written then. */
export async function saveVideoProject({ userId, accountId }: AccountScope, id: string, revision: number, doc: VideoDoc): Promise<number | null> {
  return answered(await db().rpc('save_video_project', {
    p_user_id: userId, p_account_id: accountId, p_id: id, p_revision: revision, p_doc: doc, p_media: docAssetIds(doc),
  })) as number | null
}

/** Title, caption and script lie beside the document and don't take part in its revision. */
export async function updateVideoProject({ userId, accountId }: AccountScope, id: string, values: { title?: string; caption?: string; script?: ReelScene[] }): Promise<void> {
  const rows = unwrap(await db().from('video_projects').update({ ...values, updated_at: new Date().toISOString() })
    .eq('id', id).eq('user_id', userId).eq('account_id', accountId).select('id')) as unknown[]
  if (!rows.length) throw new VideoError('project_missing')
}

export async function copyVideoProject(scope: AccountScope, id: string, title: string): Promise<string> {
  const { doc, source, script, caption } = await loadVideoProject(scope, id)
  return createVideoProject(scope, { title, doc, source, script, caption })
}

/**
 * The project and its render, and its place on the Instagram schedule; refused while its Reels is being sent. Its other
 * files stay: the owner's uploads in the library, the rest until the sweep.
 */
export async function deleteVideoProject({ userId, accountId }: AccountScope, id: string): Promise<void> {
  const files = answered(await db().rpc('delete_video_project', { p_user_id: userId, p_account_id: accountId, p_id: id })) as string[]
  await removeVideoFiles(files)
    .catch((error: unknown) => console.error('[video] render gagal dihapus, dibersihkan nanti:', describeError(error)))
}
