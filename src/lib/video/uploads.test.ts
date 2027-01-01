import { beforeEach, expect, it, vi } from 'vitest'
import { VideoError } from './error'
import { enqueueVideoJob } from './jobs'
import { finishVideoUpload, startVideoUpload } from './media'

const MB = 1024 * 1024
const store = vi.hoisted(() => ({ row: {} as Record<string, unknown>, object: null as { bytes: number; accepted: boolean } | null, room: true, did: [] as string[] }))
vi.mock('./storage', () => ({
  signVideoUpload: vi.fn(async () => 'https://uji.test/kirim'), uploadedObject: vi.fn(async () => store.object),
  acceptUpload: vi.fn(async () => { store.did.push('accept') }), removeUploads: vi.fn(async (paths: string[]) => { if (paths.length) store.did.push('removeUploads') }),
  removeVideoFiles: vi.fn(async () => { store.did.push('removeVideoFiles') }), signVideoPaths: vi.fn(async () => new Map()),
}))
vi.mock('./jobs', () => ({ enqueueVideoJob: vi.fn(async () => { store.did.push('enqueue') }) }))
vi.mock('../storage-quota', () => ({ hasStorageRoom: vi.fn(async () => store.room) }))
vi.mock('../assets', () => ({ AssetInUseError: class extends Error {}, deleteAsset: vi.fn(), signMediaUrls: vi.fn(async () => []) }))
vi.mock('../supabase', () => {
  const answer = (data: unknown) => {
    const query: unknown = new Proxy({}, { get: (_, key) => key === 'then' ? (done: (value: unknown) => void) => done({ data, error: null }) : () => query })
    return query
  }
  return {
    unwrap: ({ data }: { data: unknown }) => data,
    db: () => ({ rpc: () => answer([]), from: () => ({ select: () => answer([store.row]), insert: () => answer([{}]), update: (next: { status: string; error_code?: string }) => { store.did.push([next.status, next.error_code].filter(Boolean).join(' ')); return answer([{}]) }, delete: () => { store.did.push('deleteRow'); return answer([{}]) } }) }),
  }
})

const scope = { userId: 'u', accountId: 'ig' } as Parameters<typeof startVideoUpload>[0]
const file = (name: string, bytes: number) => ({ name, type: '', bytes, recorded: false })
beforeEach(() => { store.row = { id: 'a', raw_path: 'u/raw/a', account_id: 'ig', status: 'uploading', kind: 'video' }; store.object = { bytes: 5 * MB, accepted: false }; store.room = true; store.did = [] })

it('takes videos up to 20 MB, photos and audio up to 10 MB', async () => {
  for (const [name, limit] of [['a.mp4', 20], ['a.mp3', 10], ['a.jpg', 10]] as const) {
    await expect(startVideoUpload(scope, file(name, limit * MB))).resolves.toMatchObject({ uploadUrl: 'https://uji.test/kirim' })
    await expect(startVideoUpload(scope, file(name, limit * MB + 1))).rejects.toMatchObject({ code: 'too_big' })
  }
  await expect(startVideoUpload(scope, file('a.exe', 1))).rejects.toMatchObject({ code: 'bad_file' })
})

it('hands out at most 60 upload links an hour to one user', async () => {
  const other = { ...scope, userId: 'banyak' }
  for (let count = 0; count < 60; count++) await startVideoUpload(other, file('a.mp3', 1))
  await expect(startVideoUpload(other, file('a.mp3', 1))).rejects.toMatchObject({ code: 'busy' })
  await expect(startVideoUpload({ ...scope, userId: 'lain' }, file('a.mp3', 1))).resolves.toBeTruthy()
})

it('lets a file in only after its real size was checked', async () => {
  await finishVideoUpload(scope, 'a')
  expect(store.did).toEqual(['accept', 'processing', 'enqueue'])
})

it('throws away what is larger than was said, or no longer fits', async () => {
  store.object = { bytes: 20 * MB + 1, accepted: false }
  await expect(finishVideoUpload(scope, 'a')).rejects.toMatchObject({ code: 'too_big' })
  expect(store.did).toEqual(['removeUploads', 'deleteRow'])
  store.did = []
  store.object = { bytes: MB, accepted: false }
  store.room = false
  await expect(finishVideoUpload(scope, 'a')).rejects.toMatchObject({ code: 'storage' })
  expect(store.did).toEqual(['removeUploads', 'deleteRow'])
})

it('does not move a file twice, and leaves a file of another account alone', async () => {
  store.object = { bytes: MB, accepted: true }
  await finishVideoUpload(scope, 'a')
  expect(store.did).toEqual(['processing', 'enqueue'])
  store.did = []
  await expect(finishVideoUpload({ ...scope, accountId: 'lain' }, 'a')).rejects.toMatchObject({ code: 'asset_missing' })
  expect(store.did).toEqual([])
})

it('says on the file itself why it could not be prepared', async () => {
  vi.mocked(enqueueVideoJob).mockRejectedValueOnce(new VideoError('daily_limit'))
  await expect(finishVideoUpload(scope, 'a')).rejects.toMatchObject({ code: 'daily_limit' })
  expect(store.did).toEqual(['accept', 'processing', 'failed daily_limit'])
})
