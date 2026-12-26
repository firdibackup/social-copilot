import 'server-only'
import type { PurchaseSnapshot } from './billing-catalog-options'
import { formatRupiah } from './billing-options'
import type { UpgradeSnapshot } from './billing-upgrade-options'
import { describeError } from './errors'
import { formatDateTime } from './format'
import { formatWhatsapp } from './whatsapp'

/** Who bought what, for the owner's Telegram. */
export interface PurchaseNotice {
  name: string | null
  email: string | null
  whatsapp: string | null
  snapshot: PurchaseSnapshot | UpgradeSnapshot | null
  amount: number
}

function purchaseLines(notice: PurchaseNotice): string[] {
  const { snapshot } = notice
  const plan = !snapshot ? null
    : 'kind' in snapshot ? `Upgrade ke ${snapshot.plan.name}`
    : `${snapshot.plan.name} ${snapshot.months} bulan`
  return [
    `Nama: ${notice.name || '-'}`,
    `Email: ${notice.email || '-'}`,
    ...(notice.whatsapp ? [`WhatsApp: ${formatWhatsapp(notice.whatsapp)}`] : []),
    ...(plan ? [`Paket: ${plan}`] : []),
    ...(snapshot && 'coupon' in snapshot && snapshot.coupon ? [`Kupon: ${snapshot.coupon.code} (-${snapshot.coupon.percent}%)`] : []),
    `Total: ${formatRupiah(notice.amount)}`,
  ]
}

/** A Mayar link was just made for this purchase; it is not paid yet. */
export function checkoutMessage(notice: PurchaseNotice, expiresAt: Date): string {
  return ['🛒 Checkout baru di Mayar (belum dibayar)', ...purchaseLines(notice), `Link berlaku sampai: ${formatDateTime(expiresAt)}`].join('\n')
}

/** Mayar confirmed the payment and its period started. */
export function paidMessage(notice: PurchaseNotice): string {
  return ['✅ Pembayaran Mayar masuk', ...purchaseLines(notice)].join('\n')
}

/**
 * Sends plain text to the owner's Telegram chat (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`; skipped while either is
 * empty). Best effort: never throws, so a notice can't fail a checkout or a payment. Never log the URL: it holds the token.
 */
export async function notifyOwner(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim()
  const chatId = process.env.TELEGRAM_CHAT_ID?.trim()
  if (!token || !chatId) return false
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) console.error('[telegram] pesan ditolak:', response.status)
    return response.ok
  } catch (error) {
    console.error('[telegram] pesan tidak terkirim:', describeError(error))
    return false
  }
}
