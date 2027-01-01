import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PostLockedError, schedulePost } from '../posts'
import { saveReelPost } from './reel-post'
import { listPlannedReels, openPlan, placePlannedPost, readPlan } from './reel-plan'
import { mayPublishReels } from './reel-publish'

/** The answers of the queries, in the order they are made; every filter hands on. */
let answers: unknown[]
const written: unknown[] = []
vi.mock('../supabase', () => {
  const query = (): unknown => new Proxy({}, {
    get: (_, name) => {
      if (name === 'then') return (done: (value: unknown) => unknown) => Promise.resolve({ data: answers.shift(), error: null }).then(done)
      return (value: unknown) => { if (name === 'update') written.push(value); return query() }
    },
  })
  return { db: () => ({ from: query }), unwrap: ({ data }: { data: unknown }) => data }
})
vi.mock('../posts', () => ({ schedulePost: vi.fn(), PostLockedError: class extends Error {} }))
vi.mock('../free-publish', () => ({ freePublishProblem: vi.fn(async () => null) }))
vi.mock('../post-threads', () => ({ setPostPlatforms: vi.fn(), PlatformError: class extends Error {} }))
vi.mock('../post-tiktok', () => ({ savePostTikTok: vi.fn(async () => null), removePostTikTok: vi.fn() }))
vi.mock('./reel-post', () => ({ saveReelPost: vi.fn(async () => 'pos') }))
vi.mock('./reel-publish', () => ({ mayPublishReels: vi.fn(async () => true) }))
vi.mock('./storage', () => ({ signVideoPaths: vi.fn(async (paths: string[]) => new Map(paths.map((path) => [path, `https://uji.test/${path}`]))) }))

const scope = { userId: 'u1', accountId: 'ig1' }
const at = '2027-01-05T12:00:00.000Z'
const plan = { caption: 'Halo', at, now: false, instagram: true, story: false, threads: false, tiktok: null }
const now = Date.parse('2027-01-04T00:00:00Z')

beforeEach(() => { vi.clearAllMocks(); answers = []; written.length = 0 })

describe('the post of a finished video', () => {
  const job = { id: 'job', user_id: 'u1', account_id: 'ig1', project_id: 'p1', finished_at: new Date().toISOString(), plan }

  it('goes on the schedule at its time, and the job says which post it is', async () => {
    answers = [job, [{ id: 'job' }]]
    await placePlannedPost('job')
    expect(saveReelPost).toHaveBeenCalledWith(scope, 'p1', 'Halo')
    expect(schedulePost).toHaveBeenCalledWith('u1', 'pos', new Date(at))
    expect(written).toEqual([{ result: { postId: 'pos' } }])
  })

  it('stays a draft without a time', async () => {
    answers = [{ ...job, plan: { ...plan, at: null } }, [{ id: 'job' }]]
    await placePlannedPost('job')
    expect(schedulePost).not.toHaveBeenCalled()
  })

  it('says why it was not made; a service that is away is asked again later', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    answers = [job, []]
    vi.mocked(mayPublishReels).mockResolvedValueOnce(false)
    await placePlannedPost('job')
    answers = [job, []]
    vi.mocked(saveReelPost).mockRejectedValueOnce(new PostLockedError())
    await placePlannedPost('job')
    expect(written).toEqual([{ result: { postError: 'publish_closed' } }, { result: { postError: 'post_locked' } }])
    written.length = 0
    answers = [job]
    vi.mocked(saveReelPost).mockRejectedValueOnce(new Error('jaringan'))
    await placePlannedPost('job')
    expect(written).toEqual([])
    answers = [{ ...job, finished_at: '2026-01-01T00:00:00Z' }, []]
    vi.mocked(saveReelPost).mockRejectedValueOnce(new Error('jaringan'))
    await placePlannedPost('job')
    expect(written).toEqual([{ result: { postError: 'server' } }])
    quiet.mockRestore()
  })

  it('leaves a render without a plan alone', async () => {
    answers = [null]
    await placePlannedPost('job')
    expect(saveReelPost).not.toHaveBeenCalled()
  })
})

describe('listPlannedReels', () => {
  const row = (id: string, project: string, over: object) => ({
    id, project_id: project, status: 'running', progress: 40, error_code: null, created_at: '2027-01-03T00:00:00Z', result: null, plan,
    video_projects: { title: project, render: null, cover: { path: `${project}.jpg` } }, ...over,
  })

  it('shows what is still being made or went wrong, by the newest render of a project', async () => {
    answers = [[
      row('j1', 'dibuat', {}),
      row('j2', 'gagal', { status: 'failed', error_code: 'stopped', plan: { ...plan, at: '2027-01-04T12:00:00.000Z' } }),
      row('j3', 'tanpa-pos', { status: 'ready', result: { postError: 'trial' }, plan: { ...plan, at: null, now: true } }),
      // Closed: its post is there, it was taken back, dropped, or a plain export came after it.
      row('j4', 'jadi', { status: 'ready', result: { postId: 'x' } }),
      row('j5', 'batal', { status: 'cancelled' }),
      row('j6', 'dibuang', { status: 'ready', result: { dropped: true } }),
      row('j7', 'ekspor', { plan: null }), row('j8', 'ekspor', { status: 'failed' }),
    ], [{ post_id: 'lama', project_id: 'dibuat' }]]
    const list = await listPlannedReels(scope, now)
    expect(list.map(({ projectId, state, error }) => [projectId, state, error])).toEqual([
      ['tanpa-pos', 'failed', 'trial'], ['gagal', 'failed', 'stopped'], ['dibuat', 'making', null],
    ])
    expect(list[2]).toMatchObject({ progress: 40, at, postIds: ['lama'], coverUrl: 'https://uji.test/dibuat.jpg', platforms: { instagram: true, threads: false, tiktok: false } })
  })

  it('has nothing to look up while nothing is planned', async () => {
    answers = [[]]
    await expect(listPlannedReels(scope, now)).resolves.toEqual([])
  })
})

it('reads a stored plan, and nothing else', async () => {
  expect(readPlan(plan)).toEqual(plan)
  expect(readPlan({ ...plan, at: 'besok' })?.at).toBeNull()
  expect([readPlan(null), readPlan('x'), readPlan({ at })]).toEqual([null, null, null])
  answers = [[{ status: 'failed', result: null, plan }]]
  await expect(openPlan('u1', 'p1')).resolves.toEqual(plan)
  answers = [[{ status: 'ready', result: { postId: 'x' }, plan }]]
  await expect(openPlan('u1', 'p1')).resolves.toBeNull()
})
