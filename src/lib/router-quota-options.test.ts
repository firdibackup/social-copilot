import { describe, expect, it } from 'vitest'
import {
  estimateImages,
  estimateProvider,
  imageCounts,
  parseUsage,
  quotaConnections,
  readAccount,
  readSnapshot,
  type QuotaAccount,
  type QuotaProvider,
} from './router-quota-options'

// Shapes as 9Router 0.6.5 answered them on 2026-12-23 (personal fields left out).
const CODEX_USAGE = {
  plan: 'plus',
  limitReached: false,
  quotas: {
    session: { used: 10, total: 100, remaining: 90, resetAt: '2026-12-23T16:22:53.000Z', unlimited: false },
    weekly: { used: 95, total: 100, remaining: 5, resetAt: '2026-12-27T02:00:19.000Z', unlimited: false },
    review_weekly: { used: 0, total: 100, remaining: 100, resetAt: null, unlimited: false },
  },
}
const GEMINI_USAGE = {
  plan: 'Antigravity',
  quotas: {
    'gemini-helium-high': { used: 0, total: 1000, remainingPercentage: 100, resetAt: '2026-12-30T11:37:01.000Z' },
    'gemini-3.1-flash-image': { used: 250, total: 1000, remainingPercentage: 75, resetAt: '2026-12-30T11:37:01.000Z' },
    gemini_weekly: { used: 0, total: 1000, remainingPercentage: 100, resetAt: '2026-12-30T11:37:02.000Z' },
  },
}
const CLAUDE_USAGE = {
  plan: 'Claude Code',
  quotas: {
    'session (5h)': { used: 6, total: 100, remaining: 94, remainingPercentage: 94, resetAt: '2026-12-23T15:00:00.000Z' },
    'weekly (7d)': { used: 94, total: 100, remaining: 6, remainingPercentage: 6, resetAt: '2026-12-25T09:00:00.000Z' },
  },
}

const codex = { id: 'c1', provider: 'codex' as const, number: 1 }
const gemini = { id: 'g1', provider: 'antigravity' as const, number: 1 }

/** Readings of one account in turn: [percent left per window, images counted so far]. */
function play(connection: { id: string; provider: QuotaProvider; number: number }, readings: [Record<string, number>, number][]): QuotaAccount {
  let account: QuotaAccount | undefined
  for (const [left, images] of readings) {
    const windows = Object.entries(left).map(([key, remaining]) => ({ key, remaining, resetAt: null }))
    account = readAccount(connection, { plan: null, windows }, images, account)
  }
  return account!
}

describe('parseUsage', () => {
  it('keeps the windows worth showing, as percent left', () => {
    expect(parseUsage('codex', CODEX_USAGE)).toEqual({
      plan: 'plus',
      windows: [
        { key: 'session', remaining: 90, resetAt: '2026-12-23T16:22:53.000Z' },
        { key: 'weekly', remaining: 5, resetAt: '2026-12-27T02:00:19.000Z' },
      ],
    })
    expect(parseUsage('antigravity', GEMINI_USAGE).windows.map((window) => [window.key, window.remaining])).toEqual([
      ['gemini-3.1-flash-image', 75],
      ['gemini_weekly', 100],
    ])
    expect(parseUsage('claude', CLAUDE_USAGE).windows.map((window) => window.remaining)).toEqual([94, 6])
  })

  it('reads an error answer as no windows', () => {
    expect(parseUsage('claude', { message: 'Claude connected. Usage API requires admin permissions.' })).toEqual({ plan: null, windows: [] })
    expect(parseUsage('antigravity', { message: 'Antigravity error', quotas: {} })).toEqual({ plan: null, windows: [] })
  })
})

describe('imageCounts and quotaConnections', () => {
  it('adds up image requests per connection, ignoring text models', () => {
    const stats = {
      byAccount: {
        'gpt-image-2.5-sunburst (codex - A)': { rawModel: 'gpt-image-2.5-sunburst', connectionId: 'c1', requests: 335 },
        'gpt-image-2.5 (codex - A)': { rawModel: 'gpt-image-2.5', connectionId: 'c1', requests: 5 },
        'gpt-6-sol (codex - A)': { rawModel: 'gpt-6-sol', connectionId: 'c1', requests: 900 },
        'gemini-3.1-flash-image (antigravity - B)': { rawModel: 'gemini-3.1-flash-image', connectionId: 'g1', requests: 9 },
      },
    }
    expect(Object.fromEntries(imageCounts(stats))).toEqual({ c1: 340, g1: 9 })
  })

  it('numbers the active quota accounts per provider by priority', () => {
    const list = quotaConnections([
      { id: 'b', provider: 'codex', priority: 2 },
      { id: 'a', provider: 'codex', priority: 1 },
      { id: 'x', provider: 'codex', priority: 3, isActive: false },
      { id: 'k', provider: 'kilocode', priority: 1 },
      { id: 'g', provider: 'antigravity', priority: 5 },
    ])
    expect(list.map((connection) => [connection.id, connection.number])).toEqual([
      ['a', 1],
      ['b', 2],
      ['g', 1],
    ])
  })
})

describe('image estimate', () => {
  it('starts Gemini at about 12 images a full week, marked as a first guess', () => {
    const account = play(gemini, [[{ 'gemini-3.1-flash-image': 50, gemini_weekly: 100 }, 9]])
    expect(estimateImages(account)).toEqual({ images: 6, rough: true })
  })

  it('has no Codex estimate until images were measured', () => {
    expect(estimateImages(play(codex, [[{ session: 90, weekly: 60 }, 100]]))).toEqual({ images: null, rough: false })
  })

  it('learns the cost of an image from readings and takes the tightest window', () => {
    // 10 images took 5 points of the week and 20 of the session.
    const account = play(codex, [
      [{ session: 90, weekly: 60 }, 100],
      [{ session: 70, weekly: 55 }, 110],
    ])
    // Session: 70 / 2 per image = 35; week: 55 / 0.5 = 110.
    expect(estimateImages(account)).toEqual({ images: 35, rough: false })
  })

  it('ignores readings without images, as that is text use on the same account', () => {
    const account = play(codex, [
      [{ weekly: 60 }, 100],
      [{ weekly: 50 }, 100],
      [{ weekly: 45 }, 110],
    ])
    expect(account.rates.weekly.perImage).toBe(0.5)
  })

  it('waits for enough images and percent before measuring', () => {
    const account = play(codex, [
      [{ weekly: 60 }, 100],
      [{ weekly: 59 }, 101],
    ])
    expect(account.rates.weekly).toMatchObject({ perImage: null, pendingUsed: 1, pendingImages: 1 })
  })

  it('starts over after a reset and blends later measurements into the earlier one', () => {
    const account = play(codex, [
      [{ weekly: 60 }, 100],
      [{ weekly: 50 }, 110], // 1 point per image
      [{ weekly: 100 }, 120], // reset: these 10 images straddle it
      [{ weekly: 92 }, 124], // 2 per image
    ])
    expect(account.rates.weekly.perImage).toBeCloseTo(0.6 * 1 + 0.4 * 2)
    expect(estimateImages(account).images).toBe(65)
  })

  it('says 0 images when any window is used up', () => {
    expect(estimateImages(play(codex, [[{ session: 92, weekly: 0 }, 100]]))).toEqual({ images: 0, rough: false })
  })

  it('does not count refused requests of an exhausted window', () => {
    const account = play(gemini, [
      [{ gemini_weekly: 0 }, 9],
      [{ gemini_weekly: 0 }, 20],
      [{ gemini_weekly: 100 }, 20],
    ])
    expect(account.rates.gemini_weekly).toMatchObject({ seeded: true, pendingImages: 0 })
  })

  it('keeps what an account learned when one reading fails', () => {
    const learned = play(codex, [
      [{ weekly: 60 }, 100],
      [{ weekly: 50 }, 110],
    ])
    const failed = readAccount(codex, null, 115, learned)
    expect(failed.available).toBe(false)
    expect(failed.rates.weekly.perImage).toBe(1)
  })

  it('adds up the accounts of one provider', () => {
    const a = play(codex, [
      [{ weekly: 60 }, 100],
      [{ weekly: 50 }, 110],
    ])
    const b = play({ ...codex, id: 'c2', number: 2 }, [[{ weekly: 0 }, 50]])
    const c = readAccount({ ...codex, id: 'c3', number: 3 }, null, 0, undefined)
    expect(estimateProvider([a, b, c])).toEqual({ accounts: 2, images: 50, rough: false, remaining: 25 })
  })

  it('leaves the total unknown while an account with quota left has no measured cost', () => {
    const measured = play(codex, [[{ weekly: 0 }, 50]])
    const fresh = play({ ...codex, id: 'c2', number: 2 }, [[{ weekly: 5 }, 300]])
    expect(estimateProvider([measured, fresh])).toMatchObject({ images: null, remaining: 3 })
  })
})

describe('readSnapshot', () => {
  it('drops malformed accounts and refuses a malformed snapshot', () => {
    expect(readSnapshot(null)).toBeNull()
    expect(readSnapshot({ accounts: [] })).toBeNull()
    const snapshot = readSnapshot({ checkedAt: '2026-12-23T12:00:00Z', accounts: [{ id: 'a', provider: 'kilocode', windows: [] }, play(codex, [[{ weekly: 5 }, 1]])] })
    expect(snapshot?.accounts.map((account) => account.id)).toEqual(['c1'])
  })
})
