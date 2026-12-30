import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { allowsId } from './access'
import { parseHit } from './requests'
import { openTikTok, searchTikTok, type ReelHit, type TikTok } from './tiktok'

vi.mock('./access', () => ({ allowsId: vi.fn(async () => true) }))

const ID = '7300000000000000001'
const good = { id: ID, user: 'rina', caption: 'Konser BTS', thumb: 'https://p16.tiktokcdn.com/a?x=1' }
let dir = ''
let server: Server
let answer: (path: string, response: ServerResponse) => void
const asked: string[] = []
const soon = () => Date.now() + 20_000
const json = (body: unknown, code = 200) => (_path: string, response: ServerResponse) => { response.writeHead(code).end(JSON.stringify(body)) }
const open = async (signal = new AbortController().signal) => (await openTikTok('u', signal)) as TikTok
const firstHit = async (tiktok: TikTok): Promise<ReelHit> => { answer = json({ status: 'ok', videos: [good] }); return (await tiktok.search('bts', soon()))[0] }

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tt-'))
  asked.length = 0
  server = createServer((request, response) => { asked.push(request.url!); answer(request.url!, response) })
  await new Promise<void>((resolve) => { server.listen(join(dir, 's'), resolve) })
  vi.stubEnv('TIKTOK_SEARCH_SOCKET', join(dir, 's'))
  vi.mocked(allowsId).mockReset().mockResolvedValue(true)
  for (const level of ['warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {})
})
afterEach(() => { server.closeAllConnections(); server.close(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('who gets TikTok films', () => {
  it('is admins and test accounts, whatever the switches say, and nobody when that can\'t be read', async () => {
    const signal = new AbortController().signal
    expect(await openTikTok('u', signal)).not.toBeNull()
    expect(allowsId).toHaveBeenCalledWith('test', 'u')
    vi.mocked(allowsId).mockResolvedValue(false)
    expect(await openTikTok('u', signal)).toBeNull()
    vi.mocked(allowsId).mockRejectedValue(new Error('Auth mati'))
    expect(await openTikTok('u', signal)).toBeNull()
    vi.mocked(allowsId).mockResolvedValue(true)
    vi.stubEnv('TIKTOK_SEARCH_SOCKET', ' ')
    expect(await openTikTok('u', signal)).toBeNull()
  })

  it('is never a browser that asks for one', async () => {
    const hit = await firstHit(await open())
    expect(() => parseHit(hit)).toThrow()
  })
})

describe('what the searcher says', () => {
  it('is checked again before it is used', async () => {
    const bad = [{ id: '1' }, { id: `${ID}/../x` }, { user: '../x' }, { user: 'a b' }, { thumb: 'https://evil.test/a' }, { thumb: 'http://p16.tiktokcdn.com/a' }, { thumb: 'https://p16.tiktokcdn.com.evil.test/a' }, { thumb: 'https://127.0.0.1/a' }]
    answer = json({ status: 'ok', videos: [...bad.map((change) => ({ ...good, ...change })), null, 7, good] })
    expect(await (await open()).search('Konser BTS', soon())).toEqual([expect.objectContaining({ key: `tiktok:${ID}`, provider: 'tiktok', kind: 'video', title: 'Konser BTS', author: '@rina', license: 'TikTok', pageUrl: `https://www.tiktok.com/@rina/video/${ID}` })])
    expect(asked).toEqual(['/cari?q=Konser%20BTS'])
  })

  it('never stops a reel: broken, busy, huge, slow or gone, it is just no film', async () => {
    const tiktok = await open()
    answer = (_path, response) => { response.end('<html>') }
    expect(await tiktok.search('a', soon())).toEqual([])
    answer = json({ status: 'penuh' }, 429)
    expect(await tiktok.search('b', soon())).toEqual([])
    answer = (_path, response) => { response.end(`"${'a'.repeat(600 * 1024)}"`) }
    expect(await tiktok.search('c', soon())).toEqual([])
    answer = () => {}
    expect(await tiktok.search('d', Date.now() + 100)).toEqual([])
    server.closeAllConnections()
    server.close()
    expect(await tiktok.search('e', soon())).toEqual([])
  })

  it('ends with the reel that was cancelled', async () => {
    const reel = new AbortController()
    const tiktok = await open(reel.signal)
    answer = () => { reel.abort(new Error('dibatalkan')) }
    await expect(tiktok.search('a', soon())).rejects.toThrow('dibatalkan')
  })

  it('is asked once per topic, and no more after TikTok refused', async () => {
    const tiktok = await open()
    const hit = await firstHit(tiktok)
    await tiktok.search('BTS', soon())
    expect(asked).toHaveLength(1)
    answer = json({ status: 'ditolak', videos: [] })
    expect(await tiktok.search('lain', soon())).toEqual([])
    expect(await tiktok.search('ketiga', soon())).toEqual([])
    await expect(tiktok.save(hit, join(dir, 'film'))).rejects.toMatchObject({ code: 'source_failed' })
    expect(asked).toHaveLength(2)
  })
})

describe('saving a film', () => {
  it('keeps it to itself', async () => {
    const tiktok = await open()
    const hit = await firstHit(tiktok)
    answer = (_path, response) => { response.end('isi film') }
    await tiktok.save(hit, join(dir, 'film'))
    expect(asked.at(-1)).toBe(`/ambil?user=rina&id=${ID}`)
    expect(await readFile(join(dir, 'film'), 'utf8')).toBe('isi film')
    expect((await stat(join(dir, 'film'))).mode & 0o777).toBe(0o600)
  })

  it('leaves nothing behind when it is too big, cut off or refused, and stops after two refusals', async () => {
    const tiktok = await open()
    const hit = await firstHit(tiktok)
    const left = async () => (await readdir(dir)).filter((name) => name !== 's')
    answer = (_path, response) => { const part = Buffer.alloc(1024 * 1024); for (let mb = 0; mb < 42; mb++) response.write(part); response.end() }
    await expect(tiktok.save(hit, join(dir, 'film'))).rejects.toMatchObject({ code: 'too_big' })
    answer = (_path, response) => { response.writeHead(200, { 'content-length': 100 }); response.write('separuh'); setTimeout(() => response.destroy(), 20) }
    await expect(tiktok.save(hit, join(dir, 'film'))).rejects.toMatchObject({ code: 'source_failed' })
    answer = json({ status: 'ditolak' }, 403)
    for (let turn = 0; turn < 3; turn++) await expect(tiktok.save(hit, join(dir, 'film'))).rejects.toMatchObject({ code: 'source_failed' })
    expect(asked.filter((path) => path.startsWith('/ambil'))).toHaveLength(4)
    expect(await left()).toEqual([])
  })
})

describe('the numbers of a film', () => {
  it('are kept only when they can be numbers of likes', async () => {
    answer = json({ status: 'ok', videos: [{ ...good, likes: 13900, comments: 'banyak' }, { ...good, id: '7300000000000000002', likes: -1 }] })
    const { hits } = await searchTikTok('viral hari ini', new AbortController().signal)
    expect(hits.map(({ likes, comments }) => [likes, comments])).toEqual([[13900, null], [null, null]])
  })
})
