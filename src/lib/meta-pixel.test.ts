import { describe, expect, it } from 'vitest'
import { isPublicPage, parseConsent, parsePixelEvent, purchaseEventId, serializePixelEvent, trackingAllowed } from './meta-pixel'

describe('Meta Pixel rules', () => {
  it('tracks page views on public pages only, never the app or admin', () => {
    for (const page of ['/', '/harga', '/fitur', '/blog', '/blog/cara-carousel', '/panduan/mulai/akun', '/privasi', '/masuk', '/daftar']) {
      expect(isPublicPage(page), page).toBe(true)
    }
    for (const page of ['/buat', '/mimo', '/balasan', '/kalender', '/admin', '/admin/pengguna', '/pengaturan', '/langganan', '/mulai', '/api/notifikasi', '/hargax']) {
      expect(isPublicPage(page), page).toBe(false)
    }
  })

  it('reads only its own consent and conversion cookies', () => {
    expect(parseConsent('y')).toBe('y')
    expect(parseConsent('n')).toBe('n')
    expect(parseConsent('yes')).toBeNull()
    expect(trackingAllowed(null)).toBe(true)
    expect(trackingAllowed(parseConsent('y'))).toBe(true)
    expect(trackingAllowed(parseConsent('n'))).toBe(false)
    expect(parsePixelEvent(serializePixelEvent('CompleteRegistration', 'reg_0123456789abcdef'))).toEqual({ name: 'CompleteRegistration', eventId: 'reg_0123456789abcdef' })
    expect(parsePixelEvent('Purchase.reg_0123456789abcdef')).toBeNull()
    expect(parsePixelEvent('CompleteRegistration.<script>')).toBeNull()
    expect(parsePixelEvent(null)).toBeNull()
    expect(purchaseEventId('3f2a')).toBe('purchase_3f2a')
  })
})
