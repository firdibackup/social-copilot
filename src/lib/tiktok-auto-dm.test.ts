import { beforeEach, describe, expect, it, vi } from 'vitest'
import { claimAnswer, claimRun, finishAnswer, listPersonRuns, listRules } from './auto-dm'
import { EMPTY_RULE, type AutoDmRule } from './auto-dm-rules'
import { TikTokApiError } from './tiktok-api'
import { runTikTokAutoDm } from './tiktok-auto-dm'
import { tiktokDmLogin } from './tiktok-connection'
import type { TikTokEvent } from './tiktok-dm'
import { sendAndRecordTikTokDm } from './tiktok-dm-send'

vi.mock('./auto-dm', () => ({
  claimAnswer: vi.fn(),
  claimRun: vi.fn(),
  finishAnswer: vi.fn(),
  listPersonRuns: vi.fn(),
  listRules: vi.fn(),
}))
vi.mock('./auto-dm-runner', () => ({ AUTO_DM_FRESH_MS: 600_000 }))
vi.mock('./tiktok-connection', () => ({
  tiktokDmLogin: { markNeedsReconnect: vi.fn() },
  TikTokReconnectError: class extends Error {},
}))
vi.mock('./tiktok-dm-send', () => ({ sendAndRecordTikTokDm: vi.fn() }))

const ACCOUNT = { userId: 'user-1', accountId: '1784' }
const rule: AutoDmRule = {
  ...EMPTY_RULE,
  id: '00000000-0000-4000-8000-000000000001',
  platform: 'tiktok',
  isActive: true,
  createdAt: new Date('2027-01-01T00:00:00Z'),
  name: 'Harga',
  keywords: ['HARGA'],
  dmTrigger: true,
  mainText: 'Harganya Rp25.000 ya kak',
}
const message = (overrides: Partial<Extract<TikTokEvent, { kind: 'message' }>['message']> = {}): TikTokEvent => ({
  openId: 'toko',
  kind: 'message',
  message: {
    mid: 'm1',
    personId: 'pembeli',
    threadId: 'c1',
    username: 'rina.kopi',
    fromCustomer: true,
    text: 'HARGA dong',
    sentAt: new Date(),
    ...overrides,
  },
})
const comment: TikTokEvent = {
  openId: 'toko',
  kind: 'comment',
  comment: { id: 'k1', personId: 'pembeli', username: 'rina.kopi', text: 'HARGA berapa?' },
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.mocked(listRules).mockResolvedValue([rule])
  vi.mocked(listPersonRuns).mockResolvedValue(new Map())
  vi.mocked(claimRun).mockResolvedValue('run-1')
  vi.mocked(claimAnswer).mockResolvedValue({ id: 'run-1' } as Awaited<ReturnType<typeof claimAnswer>>)
  vi.mocked(sendAndRecordTikTokDm).mockResolvedValue('m2')
})

describe('runTikTokAutoDm', () => {
  it('answers a DM with the keyword in its own conversation', async () => {
    await runTikTokAutoDm(ACCOUNT, message())
    expect(listRules).toHaveBeenCalledWith('user-1', '1784', 'tiktok')
    expect(sendAndRecordTikTokDm).toHaveBeenCalledExactlyOnceWith(
      ACCOUNT,
      { id: 'pembeli', username: 'rina.kopi' },
      { threadId: 'c1' },
      'Harganya Rp25.000 ya kak',
    )
    expect(finishAnswer).toHaveBeenCalledWith('user-1', 'run-1', expect.objectContaining({ step: 'main_sent', error: null }))
  })

  it('answers a comment with the DM TikTok allows for it', async () => {
    await runTikTokAutoDm(ACCOUNT, comment)
    expect(sendAndRecordTikTokDm).toHaveBeenCalledWith(ACCOUNT, expect.anything(), { commentId: 'k1' }, rule.mainText)
  })

  it('stays quiet for its own messages, old ones, other words and a run someone else claimed', async () => {
    await runTikTokAutoDm(ACCOUNT, message({ fromCustomer: false }))
    await runTikTokAutoDm(ACCOUNT, message({ sentAt: new Date(Date.now() - 3_600_000) }))
    await runTikTokAutoDm(ACCOUNT, message({ text: 'halo kak' }))
    vi.mocked(claimAnswer).mockResolvedValue(null)
    await runTikTokAutoDm(ACCOUNT, message())
    vi.mocked(claimRun).mockResolvedValue(null)
    await runTikTokAutoDm(ACCOUNT, comment)
    expect(sendAndRecordTikTokDm).not.toHaveBeenCalled()
  })

  it("puts TikTok's refusal on the run, and asks for a new login when the token is dead", async () => {
    vi.mocked(sendAndRecordTikTokDm).mockRejectedValueOnce(new TikTokApiError('User blocked messages', '40064', 200))
    await runTikTokAutoDm(ACCOUNT, message())
    expect(finishAnswer).toHaveBeenLastCalledWith(
      'user-1',
      'run-1',
      expect.objectContaining({ step: 'failed', error: 'TikTok menolak: User blocked messages' }),
    )
    expect(tiktokDmLogin.markNeedsReconnect).not.toHaveBeenCalled()

    vi.mocked(tiktokDmLogin.markNeedsReconnect).mockResolvedValue(undefined)
    vi.mocked(sendAndRecordTikTokDm).mockRejectedValueOnce(new TikTokApiError('Invalid token', '40105', 200))
    await runTikTokAutoDm(ACCOUNT, message())
    expect(tiktokDmLogin.markNeedsReconnect).toHaveBeenCalledWith('user-1')
  })

  it('never throws, because the webhook has answered already', async () => {
    vi.mocked(listRules).mockRejectedValue(new Error('database mati'))
    await expect(runTikTokAutoDm(ACCOUNT, message())).resolves.toBeUndefined()
  })
})
