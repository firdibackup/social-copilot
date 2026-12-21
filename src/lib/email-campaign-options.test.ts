import { describe, expect, it } from 'vitest'

import {
  audienceCounts,
  broadcastName,
  MAX_BROADCAST_NAME,
  emailImageHtml,
  insertBlock,
  parseCampaign,
  parseResendDate,
  pickRecipients,
  previewHtml,
  recipientsCsv,
  UNSUBSCRIBE_TAG,
  withUnsubscribe,
  type RecipientSource,
} from './email-campaign-options'
import { emailTemplates } from './email-templates'

const now = new Date('2026-12-21T00:00:00Z')
const day = 86_400_000
const user = (email: string, extra: Partial<RecipientSource> = {}): RecipientSource => ({
  email, name: null, bannedUntil: null, activeUntil: null, ...extra,
})

const users = [
  user('Aktif@Contoh.id', { name: '  Sari  Dewi ', activeUntil: new Date(now.getTime() + day) }),
  user('lewat@contoh.id', { activeUntil: new Date(now.getTime() - day) }),
  user('baru@contoh.id'),
  user('aktif@contoh.id', { activeUntil: new Date(now.getTime() + day) }),
  user('blokir@contoh.id', { bannedUntil: new Date(now.getTime() + day) }),
  user(''),
  user('bukan-email'),
]

describe('pickRecipients', () => {
  it('keeps each valid, unblocked address once, lowercased, with a first name', () => {
    expect(pickRecipients(users, 'all', now)).toEqual([
      { email: 'aktif@contoh.id', firstName: 'Sari' },
      { email: 'lewat@contoh.id', firstName: '' },
      { email: 'baru@contoh.id', firstName: '' },
    ])
  })

  it('splits users by their paid period', () => {
    expect(pickRecipients(users, 'active', now).map((r) => r.email)).toEqual(['aktif@contoh.id'])
    expect(pickRecipients(users, 'expired', now).map((r) => r.email)).toEqual(['lewat@contoh.id'])
    expect(pickRecipients(users, 'never', now).map((r) => r.email)).toEqual(['baru@contoh.id'])
    expect(audienceCounts(users, now)).toEqual({ all: 3, active: 1, never: 1, expired: 1 })
  })
})

describe('parseCampaign', () => {
  it('accepts a campaign and tidies the subject', () => {
    expect(parseCampaign({ audience: 'never', subject: '  Diskon\n20% ', html: ' <p>Hai</p> ' })).toEqual({
      value: { audience: 'never', subject: 'Diskon 20%', html: '<p>Hai</p>' },
    })
  })

  it('names the first field that is wrong', () => {
    expect(parseCampaign({ audience: 'semua', subject: 'a', html: 'b' })).toEqual({ error: 'audience' })
    expect(parseCampaign({ audience: 'all', subject: ' ', html: 'b' })).toEqual({ error: 'subject' })
    expect(parseCampaign({ audience: 'all', subject: 'x'.repeat(151), html: 'b' })).toEqual({ error: 'subjectLong' })
    expect(parseCampaign({ audience: 'all', subject: 'a', html: '' })).toEqual({ error: 'html' })
    expect(parseCampaign({ audience: 'all', subject: 'a', html: 'x'.repeat(200_001) })).toEqual({ error: 'htmlLong' })
  })
})

describe('withUnsubscribe', () => {
  it('adds an unsubscribe link before </body> only when the HTML has none', () => {
    const html = withUnsubscribe('<html><body><p>Hai</p></BODY></html>', 'Berhenti')
    expect(html).toMatch(new RegExp(`<p>Hai</p><p [^>]*><a href="${UNSUBSCRIBE_TAG.replace(/[{}]/g, '\\$&')}"[^>]*>Berhenti</a></p></BODY>`))
    expect(withUnsubscribe(html, 'Berhenti')).toBe(html)
    expect(withUnsubscribe('<p>Hai</p>', 'x')).toContain(`<p>Hai</p><p `)
  })

  it('every template sends with the link and previews without tags', () => {
    for (const template of emailTemplates('https://carousely.ai.id')) {
      const sent = withUnsubscribe(template.html, 'Berhenti')
      expect(sent).toContain(UNSUBSCRIBE_TAG)
      expect(previewHtml(sent)).not.toContain('{{{')
    }
  })
})

describe('previewHtml', () => {
  it('fills the first name, else the fallback, and blanks the unsubscribe link', () => {
    const html = `Halo {{{contact.first_name|Kak}}} {{{ contact.last_name }}}<a href="${UNSUBSCRIBE_TAG}">x</a>`
    expect(previewHtml(html)).toBe('Halo Kak <a href="#">x</a>')
    expect(previewHtml(html, 'Sari')).toBe('Halo Sari <a href="#">x</a>')
  })
})

describe('recipientsCsv', () => {
  it('quotes names with commas and quotes', () => {
    expect(recipientsCsv([{ email: 'a@b.id', firstName: 'Ani, "AA"' }, { email: 'c@d.id', firstName: '' }])).toBe(
      'email,first_name\na@b.id,"Ani, ""AA"""\nc@d.id,',
    )
  })
})

describe('parseResendDate', () => {
  it('reads Postgres timestamps', () => {
    expect(parseResendDate('2026-11-01 15:13:31.723+00')?.toISOString()).toBe('2026-11-01T15:13:31.723Z')
    expect(parseResendDate(null)).toBeNull()
    expect(parseResendDate('nanti')).toBeNull()
  })
})

describe('emailImageHtml', () => {
  it('escapes attributes and links only http(s)', () => {
    const html = emailImageHtml({ url: 'https://x.id/a.jpg?a=1&b=2', alt: ' Promo "20%" ', href: 'https://carousely.ai.id/harga' })
    expect(html).toContain('src="https://x.id/a.jpg?a=1&amp;b=2" alt="Promo &quot;20%&quot;" width="496"')
    expect(html).toContain('<a href="https://carousely.ai.id/harga" target="_blank"><img')
    expect(emailImageHtml({ url: 'https://x.id/a.jpg', alt: '', href: 'javascript:alert(1)' })).not.toContain('<a ')
  })
})

describe('insertBlock', () => {
  const html = emailTemplates('https://carousely.ai.id')[0].html
  it('goes at the cursor, else after the greeting', () => {
    expect(insertBlock('ab', 'X', 1)).toEqual({ html: 'a\nX\nb', cursor: 4 })
    const after = insertBlock(html, 'X', null).html
    expect(after.indexOf('X')).toBeGreaterThan(after.indexOf('Halo'))
    expect(after.indexOf('X')).toBeLessThan(after.indexOf('Konten Instagram'))
    expect(insertBlock('<body></body>', 'X', null).html).toBe('<body>\nX\n</body>')
  })
})

describe('broadcastName', () => {
  it('keeps a short subject whole', () => {
    expect(broadcastName('Diskon', 'Pelanggan aktif')).toBe('Diskon · Pelanggan aktif')
  })

  it('shortens a long subject so the name fits Resend and still names the audience', () => {
    const name = broadcastName('🎉 Promo akhir tahun: diskon 50% untuk semua paket Carousely, hanya minggu ini saja!', 'Belum pernah berlangganan')
    expect(name.length).toBeLessThanOrEqual(MAX_BROADCAST_NAME)
    expect(name).toMatch(/^🎉 Promo akhir tahun.*… · Belum pernah berlangganan$/)
  })
})
