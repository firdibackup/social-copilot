import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyDoc, newClip } from './defaults'
import { deleteVideoProject, listVideoProjects, loadVideoProject } from './projects'

const tables = vi.hoisted(() => ({ rows: {} as Record<string, unknown[]>, deleted: [] as string[] }))
/** A Supabase query that answers with the table's rows, whatever it filters on; `eq('id')` picks one. */
vi.mock('../supabase', () => ({
  unwrap: ({ data }: { data: unknown }) => data,
  db: () => ({ from: (table: string) => {
    let rows = (tables.rows[table] ?? []) as { id?: string }[]
    let deleting = false
    const query: Record<string, unknown> = {}
    for (const step of ['select', 'in', 'order', 'limit']) query[step] = () => query
    query.delete = () => { deleting = true; return query }
    query.eq = (column: string, value: string) => { if (column === 'id') { rows = rows.filter((row) => row.id === value); if (deleting) tables.deleted.push(value) } return query }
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
  tables.deleted = []
  tables.rows = { video_projects: [
    row('baik', { ...emptyDoc('1:1'), clips: [newClip({ kind: 'color', color: '#000000' }, 4000)] }),
    row('rusak', { version: 9, clips: 'bukan daftar' }),
  ] }
})

describe('a project whose document is damaged', () => {
  it('stays in the list without taking the others along', async () => {
    const list = await listVideoProjects(scope)
    expect(list.map(({ id, ratio, durationMs }) => [id, ratio, durationMs])).toEqual([['baik', '1:1', 4000], ['rusak', '9:16', 0]])
  })

  it('says so when it is opened, and can be deleted', async () => {
    await expect(loadVideoProject(scope, 'rusak')).rejects.toMatchObject({ code: 'project_broken' })
    await deleteVideoProject(scope, 'rusak')
    expect(tables.deleted).toEqual(['rusak'])
  })
})
