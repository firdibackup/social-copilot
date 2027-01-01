import { afterEach, describe, expect, it, vi } from 'vitest'
import { exchangeTikTokCode, fetchTikTokPostStatus, startTikTokPhotoPost, startTikTokVideoPost } from './tiktok-api'

const answer = (body: string, status = 200) => {
  const fetcher = vi.fn(async () => new Response(body, { status }))
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('TikTok API', () => {
  it('keeps every digit of a post id', async () => {
    answer('{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[7300000000000000123]},"error":{"code":"ok"}}')

    expect(await fetchTikTokPostStatus('t', 'pub')).toEqual({ state: 'published', failReason: null, postId: '7300000000000000123' })
  })

  it('tells a refusal from an open outcome', async () => {
    const options = { title: '', caption: null, privacy: 'SELF_ONLY', allowComment: false, allowDuet: false, allowStitch: false, brandOrganic: false, brandContent: false, isAigc: false } as const
    answer('{"error":{"code":"spam_risk_too_many_posts","message":"Too many"}}', 403)
    await expect(startTikTokPhotoPost('t', options, '', [])).rejects.toMatchObject({ code: 'spam_risk_too_many_posts', isRefusal: true })

    answer('<html>', 502)
    await expect(startTikTokPhotoPost('t', options, '', [])).rejects.toMatchObject({ code: null, isRefusal: false })
  })

  it('switches comments off unless they were allowed', async () => {
    const fetcher = answer('{"data":{"publish_id":"pub"},"error":{"code":"ok"}}')
    await startTikTokPhotoPost(
      't',
      { title: 'Judul', caption: null, privacy: 'SELF_ONLY', allowComment: false, allowDuet: false, allowStitch: false, brandOrganic: true, brandContent: false, isAigc: true },
      'Caption',
      ['https://app/a.jpg'],
    )

    const [, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit]
    expect(JSON.parse(String(init.body))).toMatchObject({
      media_type: 'PHOTO',
      post_mode: 'DIRECT_POST',
      is_aigc: true,
      post_info: { title: 'Judul', description: 'Caption', disable_comment: true, brand_organic_toggle: true, brand_content_toggle: false },
      source_info: { source: 'PULL_FROM_URL', photo_images: ['https://app/a.jpg'] },
    })
  })

  it('posts a video with its caption as the title', async () => {
    const fetcher = answer('{"data":{"publish_id":"pub"},"error":{"code":"ok"}}')
    await startTikTokVideoPost('t', { title: '', caption: null, privacy: 'SELF_ONLY', allowComment: false, allowDuet: false, brandOrganic: false, brandContent: false, allowStitch: true, isAigc: true }, 'x'.repeat(2300), 'https://app/v.mp4')

    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit]
    expect(url.pathname).toBe('/v2/post/publish/video/init/')
    expect(JSON.parse(String(init.body))).toMatchObject({
      post_info: { title: 'x'.repeat(2200), privacy_level: 'SELF_ONLY', disable_duet: true, disable_stitch: false, is_aigc: true },
      source_info: { source: 'PULL_FROM_URL', video_url: 'https://app/v.mp4' },
    })
  })

  it('reads the string errors of the login endpoint', async () => {
    vi.stubEnv('TIKTOK_CLIENT_KEY', 'k')
    vi.stubEnv('TIKTOK_CLIENT_SECRET', 's')
    vi.stubEnv('TIKTOK_REDIRECT_URI', 'https://app/api/auth/tiktok/callback')
    answer('{"error":"invalid_grant","error_description":"Expired"}', 400)

    await expect(exchangeTikTokCode('c')).rejects.toMatchObject({ code: 'invalid_grant', isInvalidToken: true })
  })

  it('sends the login form without a charset, which TikTok refuses', async () => {
    vi.stubEnv('TIKTOK_CLIENT_KEY', 'k')
    vi.stubEnv('TIKTOK_CLIENT_SECRET', 's')
    vi.stubEnv('TIKTOK_REDIRECT_URI', 'https://app/api/auth/tiktok/callback')
    const fetcher = answer('{"error":"invalid_grant"}')
    await exchangeTikTokCode('c').catch(() => {})

    const [url, init] = fetcher.mock.calls[0] as unknown as [URL, RequestInit]
    expect(new Request(url, init).headers.get('content-type')).toBe('application/x-www-form-urlencoded')
  })
})
