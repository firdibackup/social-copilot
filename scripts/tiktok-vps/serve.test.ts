import { mkdtemp, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { Server } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** What Chrome and yt-dlp answer; the service itself runs as it is, on a socket of its own. */
const fake = vi.hoisted(() => ({ open: vi.fn(), page: vi.fn(), film: vi.fn() }))
vi.mock('./chrome.mjs', () => ({
  openChrome: async () => ({ withPage: (work: (send: unknown, listen: unknown) => unknown) => fake.open(work), close: () => {} }),
}))
vi.mock('./film.mjs', () => ({ withFilm: fake.film }))

const ID = '7300000000000000001'
const found = (path: string) => ({
  found: Array.from({ length: 12 }, (_, at) => ({ href: `https://www.tiktok.com/@rina/video/73000000000000000${at + 10}`, thumb: 'https://p16.tiktokcdn.com/a', alt: path })), title: 'BTS', path, captcha: false,
})
const shut: { close: () => unknown }[] = []
let socketPath = ''

const get = (path: string, method = 'GET') => new Promise<{ code: number; body: string }>((resolve, reject) => {
  request({ socketPath, path, method, agent: false }, (answer) => {
    let body = ''
    answer.on('data', (chunk) => { body += chunk }).on('end', () => resolve({ code: answer.statusCode!, body })).on('error', reject)
  }).on('error', reject).end()
})
const status = async (path: string) => { const { code, body } = await get(path); return [code, JSON.parse(body).status] }

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fake.page.mockReset().mockImplementation((path: string) => ({ status: 200, page: found(path) }))
  // Chrome's part of a visit: the address it is sent to, and what it then reads there.
  fake.open.mockReset().mockImplementation(async (work) => {
    let seen: { status: number; page: unknown }
    let tell: (event: unknown) => void = () => {}
    return work(async (method: string, params: { url?: string }) => {
      if (method === 'Page.navigate') {
        const url = new URL(params.url!)
        expect(url.origin).toBe('https://www.tiktok.com')
        seen = await fake.page(url.pathname)
        tell({ method: 'Network.responseReceived', params: { type: 'Document', response: { status: seen.status } } })
      }
      // Every look at the page is five seconds later, so a visit that finds nothing ends soon.
      if (method === 'Runtime.evaluate') vi.setSystemTime(Date.now() + 5000)
      return method === 'Runtime.evaluate' ? { result: { value: JSON.stringify(seen.page) } } : {}
    }, (listener: typeof tell) => { tell = listener })
  })
  fake.film.mockReset()
  const dir = await mkdtemp(join(tmpdir(), 'tt-'))
  socketPath = join(dir, 's')
  const listen = Server.prototype.listen
  const ready = new Promise<void>((resolve) => {
    vi.spyOn(Server.prototype, 'listen').mockImplementation(function (this: Server, ...args: unknown[]) {
      expect(args[0]).toEqual({ fd: 3 })
      shut.push(this)
      return listen.call(this, socketPath, () => resolve())
    } as never)
  })
  vi.stubEnv('LISTEN_FDS', '1')
  await import('./serve.mjs')
  await ready
})
afterEach(() => {
  for (const server of shut.splice(0)) server.close()
  process.removeAllListeners('SIGTERM')
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('the TikTok searcher', () => {
  it('opens no port by itself', async () => {
    vi.resetModules()
    vi.stubEnv('LISTEN_FDS', '')
    await expect(import('./serve.mjs')).rejects.toThrow('carousely-tiktok.socket')
  })

  it('answers a topic once and then from memory', async () => {
    const { code, body } = await get('/cari?q=konser+bts')
    expect(code).toBe(200)
    expect(JSON.parse(body)).toMatchObject({ status: 'ok', videos: expect.arrayContaining([{ id: '7300000000000000010', user: 'rina', caption: '/discover/konser-bts', thumb: 'https://p16.tiktokcdn.com/a', likes: null, comments: null }]) })
    await get('/cari?q=Konser%20BTS')
    expect(fake.page).toHaveBeenCalledTimes(1)
  })

  it('refuses everything it was not made for, without asking TikTok', async () => {
    for (const path of ['/cari', '/cari?q=', '/cari?q=..%2F..', `/cari?q=${'a'.repeat(101)}`, `/ambil?user=a&id=1`, `/ambil?user=..%2Fx&id=${ID}`, `/ambil?user=a&id=${ID}%0A--exec`, '/ambil']) expect(await status(path), path).toEqual([400, 'salah'])
    for (const path of ['/', '/etc/passwd', '/cari/../ambil']) expect((await get(path)).code, path).toBeGreaterThanOrEqual(400)
    expect((await get('/cari?q=bts', 'POST')).code).toBe(404)
    expect((await get(`/cari?q=${'a'.repeat(5000)}`)).code).toBe(431)
    expect(fake.page).not.toHaveBeenCalled()
    expect(fake.film).not.toHaveBeenCalled()
  })

  it('tries an empty topic once more', async () => {
    fake.page.mockImplementationOnce((path: string) => ({ status: 200, page: { ...found(path), found: [] } }))
    expect(await status('/cari?q=konser+bts')).toEqual([200, 'ok'])
    expect(fake.page.mock.calls.flat()).toEqual(['/discover/konser-bts', '/discover/konser-bts'])
    // A topic TikTok doesn't know ends on Explore: no use in asking again.
    fake.page.mockClear().mockImplementation((path: string) => ({ status: 200, page: { ...found('/explore'), title: `Explore ${path}` } }))
    expect(await status('/cari?q=entah+apa')).toEqual([200, 'kosong'])
    expect(fake.page.mock.calls.flat()).toEqual(['/discover/entah-apa'])
  }, 15_000)

  it('counts two pages turned away together as one refusal', async () => {
    fake.page.mockImplementation((path: string) => ({ status: 403, page: { ...found(path), found: [] } }))
    expect(await Promise.all([status('/cari?q=satu'), status('/cari?q=dua')])).toEqual([[200, 'ditolak'], [200, 'ditolak']])
    expect(fake.page).toHaveBeenCalledTimes(2)
    fake.page.mockImplementation((path: string) => ({ status: 200, page: found(path) }))
    vi.setSystemTime(Date.now() + 31 * 60_000)
    expect(await status('/cari?q=satu')).toEqual([200, 'ok'])
  })

  it('stops asking for half an hour when TikTok refuses, then twice as long', async () => {
    fake.page.mockImplementation((path: string) => ({ status: 403, page: { ...found(path), found: [] } }))
    expect(await status('/cari?q=bts')).toEqual([200, 'ditolak'])
    expect(await status('/cari?q=lain')).toEqual([200, 'ditolak'])
    expect(await status(`/ambil?user=a&id=${ID}`)).toEqual([403, 'ditolak'])
    expect(fake.page).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + 31 * 60_000)
    await get('/cari?q=lain')
    vi.setSystemTime(Date.now() + 31 * 60_000)
    await get('/cari?q=lain')
    expect(fake.page).toHaveBeenCalledTimes(2)
    fake.page.mockImplementation((path: string) => ({ status: 200, page: found(path) }))
    vi.setSystemTime(Date.now() + 30 * 60_000)
    expect(await status('/cari?q=lain')).toEqual([200, 'ok'])
  })

  it('opens two pages at once, lets twenty wait and turns the rest away', async () => {
    let free = () => {}
    const gate = new Promise<void>((resolve) => { free = resolve })
    let open = 0
    let most = 0
    fake.page.mockImplementation(async (path: string) => { most = Math.max(most, ++open); await gate; open--; return { status: 200, page: found(path) } })
    const asked = Array.from({ length: 50 }, (_, at) => get(`/cari?q=topik+${at}`))
    await vi.waitFor(async () => expect((await Promise.race([Promise.all(asked.slice(-1)), new Promise<[{ code: number }]>((resolve) => { setTimeout(() => resolve([{ code: 0 }]), 50) })]))[0].code).toBe(429), 5000)
    free()
    const codes = (await Promise.all(asked)).map(({ code }) => code)
    expect(codes.filter((code) => code === 200)).toHaveLength(22)
    expect(codes.filter((code) => code === 429)).toHaveLength(28)
    expect(most).toBe(2)
  }, 30_000)

  it('hands out a film, and rests after three refused ones in a row', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'tt-')), 'film.mp4')
    await writeFile(file, 'isi film')
    fake.film.mockImplementationOnce(async (_user, _id, work) => { await work(file, 8); return { status: 'ok' } })
    expect(await get(`/ambil?user=rina&id=${ID}`)).toEqual({ code: 200, body: 'isi film' })
    fake.film.mockResolvedValueOnce({ status: 'gagal' })
    expect(await status(`/ambil?user=rina&id=${ID}`)).toEqual([404, 'gagal'])
    fake.film.mockResolvedValue({ status: 'ditolak' })
    for (let turn = 0; turn < 5; turn++) expect(await status(`/ambil?user=rina&id=${ID}`)).toEqual([403, 'ditolak'])
    expect(fake.film).toHaveBeenCalledTimes(5)
  })

  it('says only that it failed when Chrome breaks', async () => {
    fake.open.mockRejectedValue(new Error('rahasia di /home/x'))
    const { code, body } = await get('/cari?q=bts')
    expect([code, body]).toEqual([502, '{"status":"gagal"}'])
  })
})
