import { createHmac } from 'node:crypto'
import { after } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { recordTikTokMessage } from '@/lib/dm'
import { runTikTokAutoDm } from '@/lib/tiktok-auto-dm'
import { findTikTokDmOwner } from '@/lib/tiktok-connection'
import { POST } from './route'

vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@/lib/dm', () => ({ recordTikTokMessage: vi.fn() }))
vi.mock('@/lib/tiktok-auto-dm', () => ({ runTikTokAutoDm: vi.fn() }))
vi.mock('@/lib/tiktok-connection', () => ({ findTikTokDmOwner: vi.fn() }))

const OWNER = { userId: 'user-1', accountId: '1784' }
const content = {
  message_id: 'm1',
  conversation_id: 'c1',
  unique_identifier: 'pembeli',
  from: 'rina.kopi',
  timestamp: Date.now(),
  type: 'text',
  text: { body: 'masih ada?' },
}
const message = { event: 'im_receive_msg', user_openid: 'toko', content: JSON.stringify(content) }

function webhook(raw: string, secret = 'business-secret') {
  const time = Math.floor(Date.now() / 1000)
  const signature = `t=${time},s=${createHmac('sha256', secret).update(`${time}.${raw}`).digest('hex')}`
  return POST(
    new Request('https://carousely.test/api/webhooks/tiktok', {
      method: 'POST',
      body: raw,
      headers: { 'tiktok-signature': signature },
    }),
  )
}

async function runAfter() {
  for (const [task] of vi.mocked(after).mock.calls) if (typeof task === 'function') await task()
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubEnv('TIKTOK_BUSINESS_APP_ID', 'app')
  vi.stubEnv('TIKTOK_BUSINESS_SECRET', 'business-secret')
  vi.stubEnv('TIKTOK_BUSINESS_AUTH_URL', 'https://www.tiktok.com/v2/auth/authorize')
  vi.mocked(findTikTokDmOwner).mockResolvedValue(OWNER)
  vi.mocked(recordTikTokMessage).mockResolvedValue(true)
})

describe('POST /api/webhooks/tiktok', () => {
  it('stores a new message for its owner, then lets Auto DM look at it', async () => {
    expect((await webhook(JSON.stringify(message))).status).toBe(200)
    expect(recordTikTokMessage).toHaveBeenCalledWith('user-1', expect.objectContaining({ mid: 'm1', text: 'masih ada?' }))
    await runAfter()
    expect(runTikTokAutoDm).toHaveBeenCalledWith(OWNER, expect.objectContaining({ kind: 'message' }))
  })

  it('answers a repeated delivery only once', async () => {
    vi.mocked(recordTikTokMessage).mockResolvedValue(false)
    expect((await webhook(JSON.stringify(message))).status).toBe(200)
    expect(after).not.toHaveBeenCalled()
  })

  it('touches nothing for a wrong signature, broken JSON or an account nobody connected', async () => {
    expect((await webhook(JSON.stringify(message), 'lain')).status).toBe(401)
    expect((await webhook('{rusak')).status).toBe(400)
    vi.mocked(findTikTokDmOwner).mockResolvedValue(null)
    expect((await webhook(JSON.stringify(message))).status).toBe(200)
    expect(recordTikTokMessage).not.toHaveBeenCalled()
  })

  it('asks for the event again when storing it fails', async () => {
    vi.mocked(recordTikTokMessage).mockRejectedValue(new Error('database mati'))
    expect((await webhook(JSON.stringify(message))).status).toBe(500)
    expect(after).not.toHaveBeenCalled()
  })

  it('does not exist while the TikTok app is not set up', async () => {
    vi.stubEnv('TIKTOK_BUSINESS_APP_ID', '')
    expect((await webhook(JSON.stringify(message))).status).toBe(404)
  })
})
