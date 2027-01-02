import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { beforeEach, expect, it, vi } from 'vitest'
import { hasStorageRoom } from '../storage-quota'
import { cutPhoto, keyFor } from './cutout'
import { run } from './ffmpeg'
import { enqueueVideoJob } from './jobs'
import { createVideoAsset, loadVideoAssets } from './media'
import { requestCutout } from './requests'

const found = vi.hoisted(() => ({ tables: {} as Record<string, unknown> }))
vi.mock('./ffmpeg', async (original) => ({ ...await original<object>(), run: vi.fn() }))
vi.mock('./jobs', async (original) => ({ ...await original<object>(), enqueueVideoJob: vi.fn(async () => 'job') }))
vi.mock('./media', async (original) => ({ ...await original<object>(), createVideoAsset: vi.fn(async () => 'aset'), loadVideoAssets: vi.fn() }))
vi.mock('../storage-quota', () => ({ hasStorageRoom: vi.fn(async () => true) }))
vi.mock('../supabase', () => ({
  db: () => ({
    from: (table: string) => {
      const answer = Promise.resolve({ data: found.tables[table], error: null })
      const query: unknown = new Proxy({}, { get: (_, name) => name === 'then' ? answer.then.bind(answer) : () => query })
      return query
    },
  }),
}))

const scope = { userId: 'u1', accountId: 'ig1' }
const id = '11111111-1111-4111-8111-111111111111'
const row = (values: object) => ({ id, status: 'ready', kind: 'video', origin: 'pexels', storage_path: 'u1/a.mp4', duration_ms: 60_000, title: 'A', license: 'Pexels', credit: 'Budi', source_url: 'https://pexels.com/a', ...values })
const stored = (files: object[], photos: object[] = []) => vi.mocked(loadVideoAssets).mockResolvedValueOnce({ files, photos } as unknown as Awaited<ReturnType<typeof loadVideoAssets>>)
const code = (value: string) => expect.objectContaining({ code: value })

beforeEach(() => {
  vi.clearAllMocks()
  found.tables = { video_assets: [], video_jobs: null }
})

it('makes a file of its own out of a part of a film, with the maker of the film on it', async () => {
  stored([row({})])
  await expect(requestCutout(scope, { assetId: id, startMs: 2000, endMs: 9000 })).resolves.toEqual({ id: 'aset', jobId: 'job' })
  expect(createVideoAsset).toHaveBeenCalledWith(scope, { kind: 'video', origin: 'pexels', title: 'A', license: 'Pexels', credit: 'Budi', sourceUrl: 'https://pexels.com/a', cut: { from: id, startMs: 2000 } })
  expect(enqueueVideoJob).toHaveBeenCalledWith(scope, { kind: 'cutout', assetId: 'aset', payload: { endMs: 9000 } })
})

it('refuses too long a part, sound, a file of someone else, and a full account', async () => {
  stored([row({})])
  await expect(requestCutout(scope, { assetId: id, startMs: 0, endMs: 40_000 })).rejects.toEqual(code('cutout_long'))
  stored([row({ kind: 'audio' })])
  await expect(requestCutout(scope, { assetId: id, startMs: 0, endMs: 4000 })).rejects.toEqual(code('asset_missing'))
  stored([])
  await expect(requestCutout(scope, { assetId: id, startMs: 0, endMs: 4000 })).rejects.toEqual(code('asset_missing'))
  stored([], [{ id, origin: 'upload' }])
  vi.mocked(hasStorageRoom).mockResolvedValueOnce(false)
  await expect(requestCutout(scope, { assetId: id })).rejects.toEqual(code('storage'))
  expect(createVideoAsset).not.toHaveBeenCalled()
})

it('gives the one that was made before instead of making it again', async () => {
  found.tables = { video_assets: [{ id: 'lama' }], video_jobs: { id: 'job lama', asset_id: 'lama' } }
  stored([row({})])
  await expect(requestCutout(scope, { assetId: id, startMs: 2000, endMs: 9000 })).resolves.toEqual({ id: 'lama', jobId: 'job lama' })
  expect(enqueueVideoJob).not.toHaveBeenCalled()
})

it('keys out more the further the subject\'s colours are from that of the background, within what a key takes', () => {
  expect(keyFor({ color: '#00ff00', apart: 0.3 })).toEqual({ color: '#00ff00', similarity: 0.12, smooth: 0.336, spill: 0.8, shadow: 0 })
  expect(keyFor({ color: '#00ff00', apart: 9 })).toMatchObject({ similarity: 1, smooth: 1 })
  expect(keyFor({ color: '#00ff00', apart: 0 })).toMatchObject({ similarity: 0, smooth: 0 })
})

it('keeps the subject of a photo in its own colours and size, and leaves the rest see-through', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cutout-'))
  try {
    // The left half is the subject.
    const see = (share: number, left = [true]) => vi.mocked(run).mockImplementationOnce(async (_, args, options) => {
      await writeFile(args[5], Buffer.from(left.flatMap((onLeft) => Array.from({ length: 320 * 320 }, (_, at) => at % 320 < 160 === onLeft ? 255 : 0))))
      options?.onStdout?.(Buffer.from(`P 1\n{"share": ${share}, "color": "#00ff00", "apart": 0.3}\n`))
      return Buffer.alloc(0)
    })
    const [source, out] = [join(dir, 'a.png'), join(dir, 'b.png')]
    await sharp({ create: { width: 600, height: 400, channels: 3, background: '#c83c14' } }).png().toFile(source)
    see(0.001)
    await expect(cutPhoto(source, out, dir, AbortSignal.timeout(5000))).rejects.toEqual(code('no_subject'))
    see(0.5)
    await cutPhoto(source, out, dir, AbortSignal.timeout(5000))
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true })
    const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x + 1) * info.channels)]
    expect([info.width, info.height, info.channels]).toEqual([600, 400, 4])
    expect([at(50, 200), at(550, 200)[3]]).toEqual([[200, 60, 20, 255], 0])
    // Shown in four ways, three have to find the same subject; mirrored it is on the right.
    see(0.5, [true, false, true, true])
    await expect(cutPhoto(source, out, dir, AbortSignal.timeout(5000), { whole: true })).rejects.toEqual(code('no_subject'))
    see(0.5, [true, true, false, false])
    await cutPhoto(source, out, dir, AbortSignal.timeout(5000), { whole: true })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
