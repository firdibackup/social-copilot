import { createTranslator } from 'next-intl'
import adminMessages from '@/../messages/id/admin.json'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { listAdminUsers, logAdminAction } from '@/lib/admin'
import { requireAdmin } from '@/lib/auth'
import { freshCampaignSegment, importContacts, listBroadcasts, sendBroadcast, sendEmail } from '@/lib/resend'
import { emailCampaignAction } from './actions'

vi.mock('next-intl/server', () => ({ getTranslations: async () => createTranslator({ locale: 'id', messages: adminMessages }) }))
vi.mock('next/cache', () => ({ refresh: vi.fn() }))
vi.mock('@/lib/auth', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/lib/admin', () => ({ listAdminUsers: vi.fn(), logAdminAction: vi.fn() }))
vi.mock('@/lib/resend', async (importOriginal) => ({
  ResendApiError: (await importOriginal<typeof import('@/lib/resend')>()).ResendApiError,
  freshCampaignSegment: vi.fn(),
  importContacts: vi.fn(),
  listBroadcasts: vi.fn(),
  sendBroadcast: vi.fn(),
  sendEmail: vi.fn(),
}))
vi.mock('server-only', () => ({}))

const ADMIN = { id: 'admin-1', email: 'owner@example.com' }
const INITIAL = { error: null, success: null }
const future = new Date(Date.now() + 86_400_000)

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries({ audience: 'active', subject: 'Diskon', html: '<p>Halo {{{contact.first_name|Kak}}}</p>', ...fields })) data.set(key, value)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireAdmin).mockResolvedValue(ADMIN)
  vi.mocked(listAdminUsers).mockResolvedValue([
    { email: 'Aktif@contoh.id', name: 'Sari Dewi', bannedUntil: null, activeUntil: future },
    { email: 'baru@contoh.id', name: null, bannedUntil: null, activeUntil: null },
  ] as Awaited<ReturnType<typeof listAdminUsers>>)
  vi.mocked(listBroadcasts).mockResolvedValue([{ id: 'b0', name: '', status: 'sent', createdAt: null, sentAt: null }])
  vi.mocked(freshCampaignSegment).mockResolvedValue('seg-1')
  vi.mocked(importContacts).mockResolvedValue({ imported: 1, failed: 0 })
  vi.mocked(sendBroadcast).mockResolvedValue('b1')
})

describe('emailCampaignAction', () => {
  it('sends the audience as a Broadcast with an unsubscribe link and logs it', async () => {
    const state = await emailCampaignAction(INITIAL, form({ intent: 'send' }))

    expect(state).toEqual({ error: null, success: 'Email sedang dikirim ke 1 kontak. Yang sudah berhenti berlangganan dilewati.' })
    expect(importContacts).toHaveBeenCalledWith('email,first_name\naktif@contoh.id,Sari', 'seg-1')
    const broadcast = vi.mocked(sendBroadcast).mock.calls[0][0]
    expect(broadcast).toMatchObject({ segmentId: 'seg-1', subject: 'Diskon', name: 'Diskon · Pelanggan aktif' })
    expect(broadcast.html).toContain('{{{contact.first_name|Kak}}}')
    expect(broadcast.html).toContain('href="{{{RESEND_UNSUBSCRIBE_URL}}}"')
    expect(logAdminAction).toHaveBeenCalledWith(ADMIN, 'send_email_campaign', null, { audience: 'active', recipients: 1, subject: 'Diskon', broadcastId: 'b1' })
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('mails a test to the admin alone, tags filled in', async () => {
    const state = await emailCampaignAction(INITIAL, form({ intent: 'test' }))

    expect(state.success).toContain('owner@example.com')
    expect(sendEmail).toHaveBeenCalledWith({ to: 'owner@example.com', subject: '[Tes] Diskon', html: expect.stringContaining('<p>Halo Kak</p>') })
    expect(vi.mocked(sendEmail).mock.calls[0][0].html).not.toContain('{{{')
    expect(freshCampaignSegment).not.toHaveBeenCalled()
  })

  it('waits while the previous Broadcast is still going out', async () => {
    vi.mocked(listBroadcasts).mockResolvedValue([{ id: 'b0', name: '', status: 'queued', createdAt: null, sentAt: null }])

    const state = await emailCampaignAction(INITIAL, form({ intent: 'send' }))

    expect(state.error).toBe(adminMessages.email.errors.busy)
    expect(freshCampaignSegment).not.toHaveBeenCalled()
    expect(sendBroadcast).not.toHaveBeenCalled()
  })

  it('refuses an invalid campaign before calling Resend', async () => {
    const state = await emailCampaignAction(INITIAL, form({ intent: 'send', subject: ' ' }))

    expect(state.error).toBe(adminMessages.email.errors.subject)
    expect(listAdminUsers).not.toHaveBeenCalled()
  })
})
