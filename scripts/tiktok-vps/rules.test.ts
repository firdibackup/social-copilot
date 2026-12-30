import { describe, expect, it } from 'vitest'
import { freshUntil, isVideo, pageOf, thumbOf, verdict, videosOf } from './rules.mjs'

const THUMB = 'https://p16-sign-va.tiktokcdn.com/a.jpeg?x-expires=2000000000'
const link = (user: string, id: string) => `https://www.tiktok.com/@${user}/video/${id}`
const ID = '7300000000000000001'

describe('what goes into a TikTok address', () => {
  it('is letters, digits and dashes only, whatever is asked for', () => {
    expect(pageOf('Konser BTS')).toBe('/discover/konser-bts')
    expect(pageOf('café Beyoncé’s')).toBe('/discover/cafe-beyonces')
    for (const topic of ['../../login', 'x@evil.com/#?a=b', 'a\r\nHost: evil', '%2e%2e%2f%2e', 'http://169.254.169.254/', '$(id) `id` ;ls']) {
      expect(pageOf(topic)).toMatch(/^\/discover\/[a-z0-9-]+$/)
    }
    expect(['', '   ', '../..', '🎤', 'a', '寿司'].filter(pageOf)).toEqual([])
    expect(pageOf('kata '.repeat(50))?.length).toBeLessThan(75)
  })

  it('names one video and nothing else', () => {
    expect(isVideo('bts.army_1', ID)).toBe(true)
    for (const [user, id] of [['', ID], ['a/b', ID], ['a b', ID], ['a?x', ID], ['--exec', '1'], ['a', `${ID}/..`], ['a', `${ID}\n`], ['a', '--exec=id'], ['a'.repeat(41), ID]]) expect(isVideo(user, id), `${user} ${id}`).toBe(false)
  })
})

describe('what comes out of a TikTok page', () => {
  it('keeps thumbnails from TikTok\'s own image servers only', () => {
    expect(thumbOf(THUMB)).toBe(THUMB)
    for (const bad of ['http://p16.tiktokcdn.com/a', 'https://p16.tiktokcdn.com.evil.test/a', 'https://evil.test/p16.tiktokcdn.com', 'https://a@p16.tiktokcdn.com/a', 'https://p16.tiktokcdn.com:8443/a',
      'https://127.0.0.1/a', 'file:///etc/passwd', 'javascript:alert(1)', `${THUMB}${'a'.repeat(2000)}`, null, 5]) expect(thumbOf(bad), String(bad)).toBeNull()
  })

  it('leaves out what is no video, and cleans the words of the rest', () => {
    const alt = '13.9K Likes, 200 Comments. TikTok video from Rina (@rina): “Konser\u202e BTS\n di Jakarta”. original sound'
    expect(videosOf([
      { href: link('rina', ID), thumb: THUMB, alt }, { href: link('rina', ID), thumb: THUMB, alt: 'kembar' },
      { href: `https://evil.test/@rina/video/${ID}`, thumb: THUMB, alt }, { href: link('rina', '7300000000000000002'), thumb: 'https://evil.test/a', alt }, null, 'x', {},
    ])).toEqual([{ id: ID, user: 'rina', caption: 'Konser BTS di Jakarta', thumb: THUMB, likes: 13_900, comments: 200 }])
    const counted = (words: string, shown?: string) => videosOf([{ href: link('rina', ID), thumb: THUMB, alt: words, shown }]).map(({ likes, comments }) => [likes, comments])[0]
    expect(counted('1.3M Likes. TikTok video from Rina (@rina): “99M Likes, 5 Comments”. x')).toEqual([1_300_000, null])
    expect(counted('1 Like, 1 Comment. TikTok video from Rina (@rina): “a”. x')).toEqual([1, 1])
    expect(counted('tanpa angka')).toEqual([null, null])
    expect(counted('A plate of rice', '38.3K\nnasi goreng')).toEqual([38_300, null])
    expect(counted('845 Likes, 3 Comments. TikTok video from Rina (@rina): “a”. x', '59.9K')).toEqual([59_900, 3])
    expect(counted('A plate of rice', '10 resep nasi goreng')).toEqual([null, null])
    expect(videosOf(Array.from({ length: 60 }, (_, at) => ({ href: link('a', `73000000000000000${at + 10}`), thumb: THUMB, alt: 'x'.repeat(900) })))).toHaveLength(20)
    expect(videosOf('bukan daftar')).toEqual([])
  })

  it('knows a refusal and a page about something else', () => {
    const page = { path: '/discover/bts', title: 'BTS', status: 200, captcha: false, videos: [1] }
    expect(verdict(page, '/discover/bts')).toBe('ok')
    expect(verdict({ ...page, videos: [] }, '/discover/bts')).toBe('kosong')
    expect(verdict({ ...page, captcha: true }, '/discover/bts')).toBe('ditolak')
    expect([401, 403, 429].map((status) => verdict({ ...page, status }, '/discover/bts'))).toEqual(['ditolak', 'ditolak', 'ditolak'])
    expect(verdict({ ...page, path: '/explore' }, '/discover/bts')).toBe('dialihkan')
    expect(verdict({ ...page, title: 'Explore - Find your favourite videos' }, '/discover/bts')).toBe('dialihkan')
  })

  it('never hands out an answer whose pictures have expired', () => {
    expect(freshUntil([{ thumb: THUMB }], 1_999_990_000_000, 6 * 3_600_000)).toBe(2_000_000_000_000 - 30 * 60_000)
    expect(freshUntil([{ thumb: 'https://p16.tiktokcdn.com/a' }], 1000, 500)).toBe(1500)
  })
})
