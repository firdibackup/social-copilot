import 'server-only'
import { listApifyKeys } from './apify-keys'
import { getAppSettings } from './app-settings'
import { creditReportMessage } from './credit-report-options'
import { describeError } from './errors'
import { getGeminiCookieInfo } from './gemini-vps'
import { readChannelOverview } from './image-channel-status'
import { getRouterQuota } from './router-quota'
import { notifyOwner } from './telegram'

/** A part that can't be read is reported as unread in the message, never a missed report. */
const quietly = <T>(promise: Promise<T>, what: string): Promise<T | null> =>
  promise.catch((error: unknown) => {
    console.warn(`[laporan-kredit] ${what} gagal dibaca:`, describeError(error))
    return null
  })

/** Sends the owner the credit report on Telegram; false when Telegram isn't set up or refused it. */
export async function sendCreditReport(label: string, now = new Date()): Promise<boolean> {
  const [settings, overview, quota, cookie, apify] = await Promise.all([
    getAppSettings(),
    quietly(readChannelOverview(now.getTime()), 'status saluran'),
    quietly(getRouterQuota(), 'kuota 9Router'),
    quietly(getGeminiCookieInfo(), 'kredit Google Gemini VPS'),
    quietly(listApifyKeys(), 'kunci Apify'),
  ])
  return notifyOwner(creditReportMessage({ now, label, config: settings.imageChannels, overview, quota, gemini: cookie?.usage ?? null, apify }))
}
