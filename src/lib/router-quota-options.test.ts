import { describe, expect, it } from 'vitest'
import {
  estimateImages,
  estimateProvider,
  GEMINI_WEEKLY_IMAGES,
  imageCounts,
  parseUsage,
  providerQuota,
  quotaConnections,
  readAccount,
  readGeminiAccount,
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

describe('a Gemini account', () => {
  // 9Router reads every Antigravity account as untouched, so these are counted from its images.
  it('has the weekly allowance minus the images of the last 7 days, as an estimate', () => {
    const account = readGeminiAccount(gemini, 20, 3, null)
    expect(estimateImages(account)).toEqual({ images: GEMINI_WEEKLY_IMAGES - 3, rough: true })
    expect(account.windows).toEqual([{ key: 'gemini-3.1-flash-image', remaining: 62.5, resetAt: null }])
  })

  it('has nothing left once the week is used, never less', () => {
    expect(estimateImages(readGeminiAccount(gemini, 9, 9, null))).toEqual({ images: 0, rough: false })
  })

  it('has nothing left until Google resets it while Google says the quota is spent', () => {
    const account = readGeminiAccount(gemini, 8, 2, '2026-12-30T11:09:11.000Z')
    expect(estimateImages(account)).toEqual({ images: 0, rough: false })
    expect(account.windows).toEqual([{ key: 'gemini-3.1-flash-image', remaining: 0, resetAt: '2026-12-30T11:09:11.000Z' }])
  })
})

describe('image estimate', () => {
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

describe('providerQuota', () => {
  const account = (id: string, provider: QuotaProvider, windows: [number, string | null][]): QuotaAccount => ({
    id,
    provider,
    number: 1,
    plan: null,
    available: true,
    windows: windows.map(([remaining, resetAt], index) => ({ key: `w${index}`, remaining, resetAt })),
    images: 0,
    rates: {},
  })

  it('is open while one account has every window left, as on 2026-12-26 when ChatGPT stayed "limit habis" for a day', () => {
    const accounts = [
      account('c1', 'codex', [[97, '2026-12-26T09:19:47Z'], [99, '2027-01-01T23:01:00Z']]),
      account('c2', 'codex', [[0, '2027-01-22T16:28:55Z']]),
      account('g1', 'antigravity', [[0, null]]),
    ]
    expect(providerQuota(accounts, 'codex')).toEqual({ open: true, until: null })
  })

  it('is spent until the first account recovers, when its empty windows all have a reset time', () => {
    const accounts = [
      account('c1', 'codex', [[0, '2026-12-26T09:00:00Z'], [0, '2026-12-27T10:00:00Z']]),
      account('c2', 'codex', [[0, '2026-12-26T12:00:00Z'], [40, '2026-12-28T00:00:00Z']]),
      account('c3', 'codex', [[0, null]]),
    ]
    expect(providerQuota(accounts, 'codex')).toEqual({ open: false, until: '2026-12-26T12:00:00.000Z' })
    expect(providerQuota([account('g1', 'antigravity', [[0, null]])], 'antigravity')).toEqual({ open: false, until: null })
  })

  it('says nothing without an account read', () => {
    expect(providerQuota([{ ...account('c1', 'codex', []), available: false }], 'codex')).toBeNull()
    expect(providerQuota([], 'antigravity')).toBeNull()
  })
})

describe('readAccount without learning', () => {
  it('shows the new reading but keeps the rates, so readings a minute apart add up as one', () => {
    const learned = play(codex, [[{ weekly: 90 }, 0], [{ weekly: 80 }, 5]])
    const quick = readAccount(codex, { plan: null, windows: [{ key: 'weekly', remaining: 78, resetAt: null }] }, 6, learned, false)
    expect(quick.windows[0].remaining).toBe(78)
    expect(quick.rates).toEqual(learned.rates)
    expect(readSnapshot({ checkedAt: '2026-12-26T05:00:00Z', ratesAt: '2026-12-26T04:56:00Z', accounts: [] })?.ratesAt).toBe('2026-12-26T04:56:00Z')
  })
})
