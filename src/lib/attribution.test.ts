import { describe, expect, it } from 'vitest'
import { nextAttribution, parseAttribution, readUtm, serializeAttribution } from './attribution'

const visit = (over: Partial<Parameters<typeof nextAttribution>[1]> = {}) => ({ ref: null, pathname: '/', referer: null, host: 'carousely.ai.id', ...over })
const NO_UTM = { utmSource: '', utmMedium: '', utmCampaign: '', utmContent: '' }

describe('sign-up attribution', () => {
  it('sets source, landing page and an outside referrer host on the first view', () => {
    expect(nextAttribution(null, visit({ ref: 'Blog-Cara-Carousel', pathname: '/blog/cara-carousel', referer: 'https://l.instagram.com/?u=x' })))
      .toEqual({ source: 'blog-cara-carousel', landingPath: '/blog/cara-carousel', referrerHost: 'l.instagram.com', ...NO_UTM })
    // Our own pages (www too) are no referrer.
    expect(nextAttribution(null, visit({ referer: 'https://www.carousely.ai.id/fitur' }))?.referrerHost).toBe('')
  })

  it('replaces only the source on a later ref, and otherwise leaves the cookie', () => {
    const first = { source: '', landingPath: '/panduan', referrerHost: 'google.com', ...NO_UTM }
    expect(nextAttribution(first, visit({ ref: 'blog-satu', pathname: '/daftar' }))).toEqual({ ...first, source: 'blog-satu' })
    expect(nextAttribution(first, visit({ pathname: '/harga' }))).toBeNull()
    expect(nextAttribution({ ...first, source: 'blog-satu' }, visit({ ref: 'blog-satu' }))).toBeNull()
  })

  it('keeps the UTM tags of an ad link, and the last campaign wins', () => {
    const params = new URLSearchParams('utm_source=facebook&utm_medium=paid_social&utm_campaign=Promo%20Desember%20|%20ID&utm_content=video-1&fbclid=x')
    const utm = readUtm(params)
    expect(utm).toEqual({ utmSource: 'facebook', utmMedium: 'paid_social', utmCampaign: 'Promo Desember | ID', utmContent: 'video-1' })
    const first = nextAttribution(null, visit({ pathname: '/harga', utm }))
    expect(first).toEqual({ source: '', landingPath: '/harga', referrerHost: '', ...utm })
    expect(nextAttribution(first, visit({ pathname: '/daftar', utm }))).toBeNull()
    const next = readUtm(new URLSearchParams('utm_source=instagram&utm_campaign=retarget'))
    expect(nextAttribution(first, visit({ utm: next }))).toEqual({ ...first, utmSource: 'instagram', utmMedium: '', utmCampaign: 'retarget', utmContent: '' })
    expect(readUtm(new URLSearchParams('utm_source=<script>&utm_medium=a%22b'))).toEqual(NO_UTM)
    expect(readUtm(new URLSearchParams(`utm_campaign=${'x'.repeat(150)}`)).utmCampaign).toHaveLength(100)
  })

  it('drops values that are not a plain ref, path or host', () => {
    expect(nextAttribution(null, visit({ ref: '<script>', referer: 'not a url' }))).toEqual({ source: '', landingPath: '/', referrerHost: '', ...NO_UTM })
    expect(parseAttribution('{"s":"a b","p":"//evil.test","r":"x/y","us":"<b>"}')).toEqual({ source: '', landingPath: '', referrerHost: '', ...NO_UTM })
    expect(parseAttribution('not json')).toBeNull()
    const value = { source: 'blog-x', landingPath: '/blog/x', referrerHost: 'google.com', utmSource: 'facebook', utmMedium: 'cpc', utmCampaign: 'launch', utmContent: '' }
    expect(parseAttribution(serializeAttribution(value))).toEqual(value)
    // A cookie written before UTM tags were kept still reads.
    expect(parseAttribution('{"s":"blog-x","p":"/blog/x","r":"google.com"}')).toEqual({ source: 'blog-x', landingPath: '/blog/x', referrerHost: 'google.com', ...NO_UTM })
  })
})
