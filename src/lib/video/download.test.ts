import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { downloadLink } from './download'
import { run } from './ffmpeg'

vi.mock('./ffmpeg', () => ({ ffmpegPath: () => 'ffmpeg', ffprobePath: () => 'ffprobe', run: vi.fn() }))

let dir = ''
beforeEach(async () => { vi.clearAllMocks(); dir = await mkdtemp(join(tmpdir(), 'tautan-')) })
afterEach(() => rm(dir, { recursive: true, force: true }))

/** yt-dlp's answer: the length it says before its filter, then, for a video that passed, the file and its facts. */
const site = (length: object, facts?: object, seconds = '') => vi.mocked(run).mockImplementation(async (command) => {
  if (command === 'ffprobe') return Buffer.from(`${seconds}\n`)
  if (facts) await writeFile(join(dir, 'link.mp4'), 'video')
  return Buffer.from([length, ...(facts ? [facts] : [])].map((line) => JSON.stringify(line)).join('\n'))
})
const get = (url = 'https://www.instagram.com/reel/abc/') => downloadLink(url, dir, 0, 'id', new AbortController().signal)
const facts = { title: 'Seduh kopi', uploader: 'kopisenja', requested_formats: [{ url: 'https://cdn.example/video.mp4' }] }

it('takes a short video, and asks nothing more when the site says its length', async () => {
  site({ duration: 300.4 }, facts)
  await expect(get('https://www.tiktok.com/@a/video/1')).resolves.toMatchObject({ kind: 'video', title: 'Seduh kopi' })
  expect(run).toHaveBeenCalledTimes(1)
})

it('refuses a long video by the length the site says, not as a link it cannot read', async () => {
  site({ duration: 3600 })
  await expect(get('https://youtu.be/abc')).rejects.toMatchObject({ code: 'link_long' })
  expect(vi.mocked(run).mock.calls[0]![1]).toContain('!is_live & duration<=?301')
})

it('measures the video itself when the site keeps its length to itself', async () => {
  site({}, facts, '1800.5')
  await expect(get()).rejects.toMatchObject({ code: 'link_long' })
  site({}, facts, '42.0')
  await expect(get()).resolves.toMatchObject({ kind: 'video' })
  site({}, facts, 'N/A')
  await expect(get()).resolves.toMatchObject({ kind: 'video' })
})

it('still calls a live stream a link that cannot be used', async () => {
  site({})
  await expect(get()).rejects.toMatchObject({ code: 'link_unsupported' })
})

it('calls it a refusal when the site names the video and then keeps the film', async () => {
  vi.mocked(run).mockRejectedValue(new Error('yt-dlp: kode 1: ERROR: ffmpeg exited with code 8'))
  await expect(get('https://youtu.be/abc')).rejects.toMatchObject({ code: 'source_blocked' })
})
