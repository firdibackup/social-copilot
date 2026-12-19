import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  claimWebhookSubscription,
  getValidAccessToken,
  markWebhooksSubscribed,
} from './connection'
import { markProfileTried, saveProfile, type Conversation } from './dm'
import { dmTriggers, ensureWebhookSubscription, freshMessages, newMessages, profilesToRead, readProfiles } from './inbox-sync'
import { fetchCustomerProfile, subscribeToWebhooks } from './instagram'

vi.mock('./connection', () => ({
  claimWebhookSubscription: vi.fn(),
  getValidAccessToken: vi.fn(),
  markNeedsReconnect: vi.fn(),
  markWebhooksSubscribed: vi.fn(),
  NeedsReconnectError: class NeedsReconnectError extends Error {},
}))
vi.mock('./auto-dm', () => ({ listAutoDmMids: vi.fn() }))
vi.mock('./dm', () => ({ markProfileTried: vi.fn(), saveProfile: vi.fn() }))
vi.mock('./instagram', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./instagram')>()),
  fetchCustomerProfile: vi.fn(),
  subscribeToWebhooks: vi.fn(),
}))

const NOW = new Date('2026-10-19T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const SCOPES = ['instagram_business_basic', 'instagram_business_manage_messages']

const conversation = (igsid: string, profileFetchedAt: Date | null): Conversation => ({
  igsid,
  username: null,
  name: null,
  lastText: 'halo',
  lastFromCustomer: true,
  lastMessageAt: NOW,
  lastIncomingAt: NOW,
  seenAt: null,
  profilePicUrl: null,
  profileFetchedAt,
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(claimWebhookSubscription).mockResolvedValue(SCOPES)
  vi.mocked(getValidAccessToken).mockResolvedValue('token')
  vi.mocked(saveProfile).mockResolvedValue()
  vi.mocked(markProfileTried).mockResolvedValue()
  vi.mocked(markWebhooksSubscribed).mockResolvedValue()
  vi.mocked(subscribeToWebhooks).mockResolvedValue()
})

describe('ensureWebhookSubscription', () => {
  it('subscribes once a connection claims the work', async () => {
    await ensureWebhookSubscription('user-1')

    expect(subscribeToWebhooks).toHaveBeenCalledWith('token', SCOPES)
    expect(markWebhooksSubscribed).toHaveBeenCalledWith('user-1')
  })

  it('does nothing once another request or a completed subscription owns it', async () => {
    vi.mocked(claimWebhookSubscription).mockResolvedValue(null)

    await ensureWebhookSubscription('user-1')

    expect(subscribeToWebhooks).not.toHaveBeenCalled()
  })
})

describe('profilesToRead', () => {
  it('takes missing and stale profiles', () => {
    const fresh = conversation('fresh', new Date(NOW.getTime() - DAY))
    const old = conversation('old', new Date(NOW.getTime() - 4 * DAY))
    const missing = conversation('missing', null)

    expect(profilesToRead([fresh, old, missing], NOW).map(({ igsid }) => igsid)).toEqual(['old', 'missing'])
  })
})

describe('readProfiles', () => {
  it('stores and returns profiles so the inbox can show them immediately', async () => {
    vi.mocked(fetchCustomerProfile).mockResolvedValue({
      username: 'budi',
      name: 'Budi',
      profilePicUrl: 'https://cdn/budi.jpg',
    })
    const item = conversation('9012', null)

    const [updated] = await readProfiles('user-1', [item])

    expect(fetchCustomerProfile).toHaveBeenCalledWith('token', '9012')
    expect(saveProfile).toHaveBeenCalledWith('user-1', '9012', {
      username: 'budi',
      name: 'Budi',
      profilePicUrl: 'https://cdn/budi.jpg',
    })
    expect(updated).toMatchObject({ username: 'budi', name: 'Budi', profilePicUrl: 'https://cdn/budi.jpg' })
  })

  it('continues after one profile fails and spaces out its next try', async () => {
    vi.mocked(fetchCustomerProfile)
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ username: 'sari', name: 'Sari', profilePicUrl: null })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const updated = await readProfiles('user-1', [conversation('bad', null), conversation('good', null)])

    expect(markProfileTried).toHaveBeenCalledWith('user-1', 'bad')
    expect(updated).toHaveLength(1)
    expect(updated[0].username).toBe('sari')
  })
})

describe('newMessages', () => {
  const message = (mid: string, sentAt: string) => ({ mid, igsid: 'c', fromCustomer: true, text: mid, sentAt: new Date(sentAt) })

  it('keeps the messages not stored yet, older gaps included, oldest first', () => {
    const remote = [
      { igsid: 'a', updatedAt: new Date('2026-10-16T08:10:26Z'), messages: [message('a2', '2026-10-16T08:10:26Z'), message('a1', '2026-10-16T07:08:00Z')] },
      { igsid: 'b', updatedAt: new Date('2026-10-03T15:05:33Z'), messages: [message('b1', '2026-10-03T15:05:33Z')] },
    ]

    expect(newMessages(remote, new Set(['a2'])).map((item) => item.mid)).toEqual(['b1', 'a1'])
  })
})

describe('what the pull hands to Auto DM', () => {
  const message = (mid: string, minutesAgo: number, fromCustomer = true) => ({
    mid, igsid: 'a', fromCustomer, text: mid, sentAt: new Date(NOW.getTime() - minutesAgo * 60_000),
  })
  const answered = (autoMids: string[], ...messages: ReturnType<typeof message>[]) =>
    dmTriggers([{ igsid: 'a', updatedAt: NOW, messages }], freshMessages(messages, NOW), new Set(autoMids)).map(
      (trigger) => trigger.kind === 'dm' && [trigger.message.mid, trigger.ownerAnswered],
    )

  it('is a DM that just came in, never an imported old one', () => {
    expect(answered([], message('baru', 1), message('lama', 11))).toEqual([['baru', false]])
  })

  it('says when the owner answered since, which Auto DM’s own DMs don’t count as', () => {
    const messages = [message('sesudah', 1), message('balasan', 2, false), message('sebelum', 3)]
    expect(answered([], ...messages)).toEqual([['sesudah', false], ['sebelum', true]])
    expect(answered(['balasan'], ...messages)).toEqual([['sesudah', false], ['sebelum', false]])
  })
})
