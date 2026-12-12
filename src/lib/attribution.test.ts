import { describe, expect, it } from 'vitest'
import { nextAttribution, parseAttribution, serializeAttribution } from './attribution'

const visit = (over: Partial<Parameters<typeof nextAttribution>[1]> = {}) => ({ ref: null, pathname: '/', referer: null, host: 'carousely.ai.id', ...over })

describe('sign-up attribution', () => {
  it('sets source, landing page and an outside referrer host on the first view', () => {
    expect(nextAttribution(null, visit({ ref: 'Blog-Cara-Carousel', pathname: '/blog/cara-carousel', referer: 'https://l.instagram.com/?u=x' })))
      .toEqual({ source: 'blog-cara-carousel', landingPath: '/blog/cara-carousel', referrerHost: 'l.instagram.com' })
    // Our own pages (www too) are no referrer.
    expect(nextAttribution(null, visit({ referer: 'https://www.carousely.ai.id/fitur' }))?.referrerHost).toBe('')
  })

  it('replaces only the source on a later ref, and otherwise leaves the cookie', () => {
    const first = { source: '', landingPath: '/panduan', referrerHost: 'google.com' }
    expect(nextAttribution(first, visit({ ref: 'blog-satu', pathname: '/daftar' }))).toEqual({ ...first, source: 'blog-satu' })
    expect(nextAttribution(first, visit({ pathname: '/harga' }))).toBeNull()
    expect(nextAttribution({ ...first, source: 'blog-satu' }, visit({ ref: 'blog-satu' }))).toBeNull()
  })

  it('drops values that are not a plain ref, path or host', () => {
    expect(nextAttribution(null, visit({ ref: '<script>', referer: 'not a url' }))).toEqual({ source: '', landingPath: '/', referrerHost: '' })
    expect(parseAttribution('{"s":"a b","p":"//evil.test","r":"x/y"}')).toEqual({ source: '', landingPath: '', referrerHost: '' })
    expect(parseAttribution('not json')).toBeNull()
    const value = { source: 'blog-x', landingPath: '/blog/x', referrerHost: 'google.com' }
    expect(parseAttribution(serializeAttribution(value))).toEqual(value)
  })
})
