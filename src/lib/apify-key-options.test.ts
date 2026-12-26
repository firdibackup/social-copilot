import { describe, expect, it } from 'vitest'
import {
  allKeysDown, apifyNoticeMessage, classifyApifyFailure, keysInTurn, keysToNotify, parseApifyUsage, readApifyToken, statusFromUsage,
  type ApifyKeyInfo,
} from './apify-key-options'

const NOW = Date.parse('2026-12-26T10:00:00Z')
const LATER = '2027-01-01T00:00:00.000Z'
const key = (slot: 1 | 2 | 3, patch: Partial<ApifyKeyInfo> = {}): ApifyKeyInfo => ({
  slot, hint: `ab${slot}x`, active: true, status: 'sehat', lastError: null, skipUntil: null, lastUsedAt: null, usage: null, checkedAt: null, ...patch,
})

describe('keysInTurn', () => {
  it('starts one key further each run and puts left-out keys last', () => {
    const keys = [key(1), key(2), key(3)]
    expect([0, 1, 2, 3].map((turn) => keysInTurn(keys, turn, NOW).map((k) => k.slot))).toEqual([[1, 2, 3], [2, 3, 1], [3, 1, 2], [1, 2, 3]])
    const spent = [key(1, { status: 'habis', skipUntil: LATER }), key(2), key(3, { active: false })]
    expect(keysInTurn(spent, 1, NOW).map((k) => k.slot)).toEqual([2, 1])
    expect(keysInTurn([key(1, { skipUntil: '2026-12-26T09:00:00Z' })], 0, NOW).map((k) => k.slot)).toEqual([1])
  })
})

describe('key status', () => {
  it('reads Apify usage and what it means', () => {
    const usage = parseApifyUsage({ data: { monthlyUsageCycle: { endAt: LATER }, limits: { maxMonthlyUsageUsd: 5 }, current: { monthlyUsageUsd: 4.2 } } })
    expect(usage).toEqual({ usedUsd: 4.2, limitUsd: 5, cycleEnd: LATER })
    expect(statusFromUsage(usage!, NOW)).toEqual({ status: 'hampir_habis', skipUntil: null })
    expect(statusFromUsage({ ...usage!, usedUsd: 5 }, NOW)).toEqual({ status: 'habis', skipUntil: LATER })
    expect(statusFromUsage({ ...usage!, usedUsd: 1 }, NOW).status).toBe('sehat')
    expect(parseApifyUsage({ data: {} })).toBeNull()
  })

  it('fails over only for what is the key\'s fault', () => {
    expect(classifyApifyFailure(402, '', NOW, LATER)).toEqual({ status: 'habis', skipUntil: LATER })
    expect(classifyApifyFailure(403, 'Monthly usage hard limit exceeded', NOW)?.status).toBe('habis')
    expect(classifyApifyFailure(401, 'User was not found', NOW)?.status).toBe('ditolak')
    expect(classifyApifyFailure(429, '', NOW)?.status).toBe('limit')
    for (const status of [0, 400, 408, 500]) expect(classifyApifyFailure(status, 'x', NOW)).toBeNull()
  })

  it('accepts only token-shaped input', () => {
    expect(readApifyToken('  apify_api_AbCdEfGhIjKlMnOpQrStUv123  ')).toBe('apify_api_AbCdEfGhIjKlMnOpQrStUv123')
    expect(readApifyToken('pendek')).toBeNull()
    expect(readApifyToken('apify api with spaces and more text')).toBeNull()
  })
})

describe('Telegram notices', () => {
  it('tells each change once, and when every key is down', () => {
    const keys = [
      { ...key(1, { status: 'habis' as const, skipUntil: LATER }), notifiedStatus: 'sehat' },
      { ...key(2, { status: 'ditolak' as const, skipUntil: LATER }), notifiedStatus: 'ditolak' },
      { ...key(3, { status: 'limit' as const }), notifiedStatus: 'sehat' },
    ]
    expect(keysToNotify(keys).map((k) => k.slot)).toEqual([1])
    expect(keysToNotify([{ ...key(1), notifiedStatus: null }]).map((k) => k.slot)).toEqual([1])
    expect(keysToNotify([{ ...key(1), notifiedStatus: 'hampir_habis' }])).toEqual([])
    expect(allKeysDown(keys.slice(0, 2), NOW)).toBe(true)
    expect(allKeysDown(keys, NOW)).toBe(false)
    const message = apifyNoticeMessage([keys[0]], keys.slice(0, 2), true, () => '1 Jan')
    expect(message).toContain('Kunci 1 (…ab1x): 🔴 Kuota bulan ini habis · pulih 1 Jan')
    expect(message).toContain('Semua kunci Apify tidak bisa dipakai')
  })
})
