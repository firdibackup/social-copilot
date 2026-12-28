import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyDoc, newClip } from './defaults'
import { docKey } from './doc-key'
import { removeVideoFiles } from './storage'
import { deleteVideoProject, getProjectPost, listVideoProjects, loadVideoProject } from './projects'

const tables = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]>, rpc: vi.fn() }))
/** A Supabase query that answers with the table's rows, whatever it filters on; `eq('id')` picks one. */
vi.mock('../supabase', () => ({
  unwrap: ({ data }: { data: unknown }) => data,
  db: () => ({ rpc: tables.rpc, from: (table: string) => {
    let rows = (tables.rows[table] ?? []) as { id?: string }[]
    const query: Record<string, unknown> = {}
    for (const step of ['select', 'in', 'order', 'limit']) query[step] = () => query
    query.eq = (column: string, value: string) => { if (column === 'id') { rows = rows.filter((row) => row.id === value) } return query }
    query.maybeSingle = async () => ({ data: rows[0] ?? null })
    query.then = (done: (answer: unknown) => unknown) => Promise.resolve({ data: rows }).then(done)
    return query
  } }),
}))
vi.mock('./media', () => ({ videoMediaByIds: vi.fn(async () => []) }))
vi.mock('./storage', () => ({ signVideoPaths: vi.fn(async () => new Map()), removeVideoFiles: vi.fn(async () => undefined) }))

const scope = { userId: 'u1', accountId: 'ig1' }
const row = (id: string, doc: unknown) => ({ id, title: id, doc, revision: 1, source: null, script: null, caption: '', render: null, rendered_at: null, updated_at: '2026-12-27T00:00:00Z' })

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  tables.rpc.mockReset().mockResolvedValue({ data: ['a.mp4'], error: null })
  tables.rows = { video_projects: [
    row('baik', { ...emptyDoc('1:1'), clips: [newClip({ kind: 'color', color: '#000000' }, 4000)] }),
    row('rusak', { version: 9, clips: 'bukan daftar' }),
  ] }
})

describe('a finished file', () => {
  it('is current again once the change after it is undone, whatever the order of the fields', async () => {
    const doc = { ...emptyDoc('9:16'), clips: [newClip({ kind: 'color', color: '#112233' }, 4000)] }
    const shuffled = Object.fromEntries(Object.entries(structuredClone(doc)).toReversed())
    const render = { path: 'p', coverPath: 'c', durationMs: 4000, width: 1080, height: 1920, bytes: 1, revision: 1, docKey: docKey(doc) }
    const changed = { ...doc, background: '#445566' }
    tables.rows = { video_projects: [
      { ...row('diurungkan', shuffled), revision: 3, render }, { ...row('diubah', changed), revision: 2, render }, { ...row('lama', doc), revision: 2, render: { ...render, docKey: undefined } },
    ] }
    expect((await listVideoProjects(scope)).map(({ id, file }) => [id, file])).toEqual([['diurungkan', 'ready'], ['diubah', 'stale'], ['lama', 'stale']])
  })
})

describe('a project whose document is damaged', () => {
  it('stays in the list without taking the others along', async () => {
    const list = await listVideoProjects(scope)
    expect(list.map(({ id, ratio, durationMs }) => [id, ratio, durationMs])).toEqual([['baik', '1:1', 4000], ['rusak', '9:16', 0]])
  })

  it('says so when it is opened, and can be deleted', async () => {
    await expect(loadVideoProject(scope, 'rusak')).rejects.toMatchObject({ code: 'project_broken' })
    await deleteVideoProject(scope, 'rusak')
    expect(tables.rpc).toHaveBeenCalledWith('delete_video_project', { p_user_id: 'u1', p_account_id: 'ig1', p_id: 'rusak' })
    expect(removeVideoFiles).toHaveBeenCalledWith(['a.mp4'])
  })
})

describe('a project with a post', () => {
  it('keeps its files when the database refuses, as while its Reels is being sent', async () => {
    vi.mocked(removeVideoFiles).mockClear()
    tables.rpc.mockResolvedValue({ data: null, error: { message: 'post_publishing', code: 'P0001' } })
    await expect(deleteVideoProject(scope, 'baik')).rejects.toMatchObject({ code: 'post_publishing' })
    expect(removeVideoFiles).not.toHaveBeenCalled()
  })

  it('answers with the scheduled one, also when a draft is newer', async () => {
    const post = (id: string, status: string) => ({ project_id: 'baik', posts: { id, status, scheduled_at: status === 'scheduled' ? '2026-12-30T01:00:00Z' : null } })
    tables.rows.post_videos = [post('p1', 'scheduled'), post('p2', 'draft')]
    expect(await getProjectPost(scope, 'baik')).toMatchObject({ id: 'p1', status: 'scheduled' })
  })
})
