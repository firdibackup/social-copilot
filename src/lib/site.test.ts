import { describe, expect, it } from 'vitest'
import robots from '@/app/robots'
import sitemap from '@/app/sitemap'

describe('robots and sitemap', () => {
  it('lists only public pages and keeps the app out of search', () => {
    process.env.APP_URL = 'https://carousely.example'
    const urls = sitemap().map(entry => entry.url)
    expect(urls.filter(url => !url.includes('/panduan/'))).toEqual([
      'https://carousely.example/', 'https://carousely.example/fitur', 'https://carousely.example/harga',
      'https://carousely.example/panduan', 'https://carousely.example/faq', 'https://carousely.example/kontak',
      'https://carousely.example/privasi', 'https://carousely.example/syarat', 'https://carousely.example/refund',
      'https://carousely.example/hapus-data',
    ])
    // Every guide article, once.
    expect(urls.filter(url => url.includes('/panduan/'))).toHaveLength(new Set(urls).size - 10)
    expect(urls).toContain('https://carousely.example/panduan/instagram/hubungkan-instagram')
    // All 13 collection pages too, each linking its articles.
    expect(urls.filter(url => /\/panduan\/[^/]+$/.test(url))).toHaveLength(13)
    expect(urls).toContain('https://carousely.example/panduan/brand')
    // No made-up dates: the content has no honest edit date.
    expect(sitemap().every(entry => entry.lastModified === undefined)).toBe(true)
    const { rules, sitemap: map } = robots()
    expect(map).toBe('https://carousely.example/sitemap.xml')
    const disallow = (Array.isArray(rules) ? rules[0] : rules).disallow
    expect(disallow).toEqual(expect.arrayContaining(['/api/', '/kalender', '/mulai', '/langganan']))
  })
})
