import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CatalogPlan } from './billing-catalog-options'
import { checkoutMessage, notifyOwner, paidMessage } from './telegram'

const fetchMock = vi.fn<typeof fetch>()
const plan = { id: 'lite', name: 'Lite' } as CatalogPlan

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('messages', () => {
  it('describes a new checkout with the buyer, plan, coupon, total and link expiry in WIB', () => {
    const text = checkoutMessage({
      name: 'Budi', email: 'budi@example.com', whatsapp: '6281234567890', amount: 79_200,
      snapshot: { version: 1, plan, months: 1, discount: 0, total: 79_200, coupon: { id: 'c', code: 'HEMAT20', percent: 20 }, couponDiscount: 19_800 },
    }, new Date('2026-12-27T05:00:00Z'))
    expect(text.replace(/\u00a0/g, ' ')).toBe([
      '🛒 Checkout baru di Mayar (belum dibayar)',
      'Nama: Budi',
      'Email: budi@example.com',
      'WhatsApp: +62 812-3456-7890',
      'Paket: Lite 1 bulan',
      'Kupon: HEMAT20 (-20%)',
      'Total: Rp 79.200',
      'Link berlaku sampai: 27 Desember 2026 pukul 12.00 WIB',
    ].join('\n'))
  })

  it('names an upgrade and leaves out what is unknown', () => {
    const text = paidMessage({ name: null, email: null, whatsapp: null, amount: 50_000,
      snapshot: { kind: 'upgrade', version: 1, plan, total: 50_000, quotedAt: '', activeUntil: '', additionalCredits: 0, terms: [] } })
    expect(text.replace(/\u00a0/g, ' ')).toBe(['✅ Pembayaran Mayar masuk', 'Nama: -', 'Email: -', 'Paket: Upgrade ke Lite', 'Total: Rp 50.000'].join('\n'))
  })
})

describe('notifyOwner', () => {
  it('sends nothing while the bot is not set up', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '')
    expect(await notifyOwner('hai')).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('posts plain text to the chat and never throws when Telegram is down', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', '123:abc')
    vi.stubEnv('TELEGRAM_CHAT_ID', '42')
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }))
    expect(await notifyOwner('hai')).toBe(true)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('https://api.telegram.org/bot123:abc/sendMessage')
    expect(JSON.parse(String(init?.body))).toEqual({ chat_id: '42', text: 'hai', disable_web_page_preview: true })

    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(await notifyOwner('hai')).toBe(false)
  })
})
