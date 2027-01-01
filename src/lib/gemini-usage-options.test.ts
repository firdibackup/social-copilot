import { describe, expect, it } from 'vitest'
import { GEMINI_CREDITS_PER_IMAGE, geminiImagesLeft, nextGeminiUsage, parseGeminiUsage, readGeminiUsage } from './gemini-usage-options'

const body = (remaining: number, resetAt = '2026-12-25T23:22:00+08:00') => ({
  accounts: [
    { id: 'akun-1', signed_in: true, usage: {
      tier: { id: 1, label: 'FREE' },
      current_5h: { window: '5h', remaining_credits: remaining, usage_level: 1 - remaining / 1200, reset_at: resetAt },
      weekly: { window: 'weekly', remaining_credits: 9000, usage_level: 0.25, reset_at: '2026-12-30T08:00:00+08:00' },
    }, quotas: [{ window: 'current_5h', total: 1200, remaining }] },
  ],
})

describe('Gemini usage', () => {
  it('reads both windows, the 5-hour total from its quota and the weekly one from the used share', () => {
    expect(parseGeminiUsage(body(437))).toEqual({
      plan: 'FREE',
      windows: [
        { key: '5h', remaining: 437, total: 1200, resetAt: '2026-12-25T15:22:00.000Z' },
        { key: 'weekly', remaining: 9000, total: 12000, resetAt: '2026-12-30T00:00:00.000Z' },
      ],
    })
    expect(parseGeminiUsage({ accounts: [{ signed_in: false, usage: {} }] })).toBeNull()
  })

  it('ignores a quota in another unit and takes the total from the used share', () => {
    const reading = body(1200)
    reading.accounts[0].quotas = [{ window: 'current_5h', total: 15, remaining: 14 }]
    expect(parseGeminiUsage(reading)?.windows[0]).toEqual({ key: '5h', remaining: 1200, total: 1200, resetAt: '2026-12-25T15:22:00.000Z' })
  })

  it('learns credits per image once 3 images are drawn, forgets them over a reset, and estimates from the tightest window', () => {
    const first = nextGeminiUsage(null, parseGeminiUsage(body(800))!, 0, 't0')
    expect(geminiImagesLeft(first)).toEqual({ images: Math.floor(800 / GEMINI_CREDITS_PER_IMAGE), rough: true })
    const two = nextGeminiUsage(first, parseGeminiUsage(body(720))!, 2, 't1')
    expect(two).toMatchObject({ measured: false, pendingUsed: 80, pendingImages: 2 })
    const three = nextGeminiUsage(two, parseGeminiUsage(body(680))!, 1, 't2')
    expect(three).toMatchObject({ measured: true, perImage: 40, pendingUsed: 0, pendingImages: 0 })
    expect(geminiImagesLeft(three)).toEqual({ images: 17, rough: false })
    const reset = nextGeminiUsage(three, parseGeminiUsage(body(1200, '2026-12-26T04:22:00+08:00'))!, 5, 't3')
    expect(reset).toMatchObject({ perImage: 40, measured: true, pendingImages: 0 })
    expect(readGeminiUsage(JSON.parse(JSON.stringify(reset)))).toEqual(reset)
  })
})
