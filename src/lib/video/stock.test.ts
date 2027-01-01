import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { getAppSettings, type AppSettings } from '../app-settings'
import { VIDEO_MAX_MS } from './doc'
import { createVideoAsset } from './media'
import { canUseStock, listStock, takeStock } from './stock'
import { stockFiles, type StockEntry } from './stock-files'
import library from './stock-library.json'

const emails: Record<string, string> = { admin: 'admin@uji.test', uji: 'kopi@uji.test', biasa: 'lain@uji.test' }
const known = vi.hoisted(() => ({ rows: [] as { id: string }[] }))
vi.mock('../app-settings', () => ({ getAppSettings: vi.fn() }))
vi.mock('../supabase', () => {
  const query = { select: () => query, eq: () => query, limit: async () => ({ data: known.rows, error: null }) }
  return {
    unwrap: ({ data }: { data: unknown }) => data,
    db: () => ({ from: () => query, auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: emails[id] } }, error: null }) } } }),
  }
})
vi.mock('./media', () => ({ createVideoAsset: vi.fn(async () => 'baru'), videoMediaByIds: async (_: string, [id]: string[]) => [{ id }] }))
vi.mock('./storage', () => ({ signVideoPaths: async (paths: string[]) => new Map(paths.map((path) => [path, `https://simpan.test/${path}`])) }))

const set = (videoAccess: AppSettings['videoAccess'], stockAccess: AppSettings['stockAccess']) => vi.mocked(getAppSettings).mockResolvedValue({ videoAccess, stockAccess } as AppSettings)
const who = () => Promise.all(Object.keys(emails).map(canUseStock))
const scope = (userId: string) => ({ userId, accountId: 'a' })

beforeEach(() => {
  known.rows = []
  vi.stubEnv('ADMIN_EMAILS', 'admin@uji.test')
  vi.stubEnv('VIDEO_TEST_EMAILS', 'kopi@uji.test')
})
afterEach(() => { vi.unstubAllEnvs(); vi.mocked(createVideoAsset).mockClear() })

it('opens to the ones both switches name', async () => {
  set('all', 'test')
  expect(await who()).toEqual([true, true, false])
  set('test', 'all')
  expect(await who()).toEqual([true, true, false])
  set('off', 'all')
  expect(await who()).toEqual([false, false, false])
  set('all', 'off')
  expect(await who()).toEqual([false, false, false])
  set('all', 'all')
  expect(await who()).toEqual([true, true, true])
})

it('refuses what this user may not take, and makes no row for it', async () => {
  set('all', 'test')
  expect(await listStock('biasa', 'id')).toEqual([])
  await expect(takeStock(scope('biasa'), 'whoosh-01', 'id')).rejects.toMatchObject({ code: 'asset_missing' })
  await expect(takeStock(scope('uji'), 'tidak-ada', 'id')).rejects.toMatchObject({ code: 'asset_missing' })
  expect(createVideoAsset).not.toHaveBeenCalled()
})

it('keeps the comedy clips with admins and test accounts when it is open to all', async () => {
  set('all', 'all')
  const groups = async (id: string) => new Set((await listStock(id, 'id')).map((item) => item.group))
  expect((await groups('biasa')).has('komedi')).toBe(false)
  expect((await groups('biasa')).has('whoosh')).toBe(true)
  expect((await groups('uji')).has('komedi')).toBe(true)
  await expect(takeStock(scope('biasa'), 'komedi-01', 'id')).rejects.toMatchObject({ code: 'asset_missing' })
})

it('lists a background with its light copy and still, in the language of the app', async () => {
  set('all', 'test')
  expect((await listStock('uji', 'en')).find((item) => item.id === 'bg-01')).toMatchObject({
    kind: 'video', title: 'Blue grid', previewUrl: 'https://simpan.test/library/bg/bg-01-proxy.mp4', posterUrl: 'https://simpan.test/library/bg/bg-01-poster.jpg',
  })
})

it('gives an account one row per file, however often it is used', async () => {
  set('all', 'test')
  expect(await takeStock(scope('uji'), 'whoosh-01', 'id')).toEqual({ id: 'baru' })
  expect(createVideoAsset).toHaveBeenCalledWith(scope('uji'), expect.objectContaining({ origin: 'stock', kind: 'audio', file: expect.objectContaining({ storage_path: 'library/sfx/whoosh-01.m4a', has_audio: true }) }))
  known.rows = [{ id: 'lama' }]
  expect(await takeStock(scope('uji'), 'whoosh-01', 'id')).toEqual({ id: 'lama' })
  expect(createVideoAsset).toHaveBeenCalledTimes(1)
})

it('holds only files the editor can use, each once', () => {
  const entries = library as StockEntry[]
  expect(entries.filter((entry) => entry.kind === 'audio')).toHaveLength(218)
  expect(entries.filter((entry) => entry.kind === 'video')).toHaveLength(31)
  expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length)
  for (const locale of ['id', 'en'] as const) expect(new Set(entries.map((entry) => `${entry.kind} ${entry.title[locale]}`)).size).toBe(entries.length)
  for (const entry of entries) {
    expect(entry.id).toMatch(/^[a-z]+-\d{2}$/)
    expect(stockFiles(entry).file.startsWith('library/')).toBe(true)
    expect(entry.durationMs).toBeGreaterThanOrEqual(entry.kind === 'audio' ? 100 : 9_000)
    expect(entry.durationMs).toBeLessThanOrEqual(VIDEO_MAX_MS)
    expect(entry.kind === 'video' ? Math.min(entry.width!, entry.height!) : 1080).toBe(1080)
    expect(entry.kind === 'audio' ? Math.max(...entry.waveform!) : 100).toBe(100)
  }
})
