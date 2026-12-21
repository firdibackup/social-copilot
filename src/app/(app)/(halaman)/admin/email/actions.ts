'use server'

import { getTranslations } from 'next-intl/server'

import { refresh } from 'next/cache'
import { listAdminUsers, logAdminAction } from '@/lib/admin'
import { requireAdmin } from '@/lib/auth'
import { broadcastName, isBroadcastBusy, parseCampaign, pickRecipients, previewHtml, recipientsCsv, withUnsubscribe } from '@/lib/email-campaign-options'
import { ConfigError, describeError } from '@/lib/errors'
import { freshCampaignSegment, importContacts, listBroadcasts, ResendApiError, sendBroadcast, sendEmail } from '@/lib/resend'
import type { FormState } from '../actions'

const failed = (error: string): FormState => ({ error, success: null })

/**
 * Admin › Email. `intent` "test" mails the campaign to the admin alone; "send" sends it to every user of `audience`
 * as a Resend Broadcast, so it doesn't use the transactional quota and Resend handles unsubscribes.
 */
export async function emailCampaignAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const t = await getTranslations('admin')
  const admin = await requireAdmin()
  const parsed = parseCampaign({ audience: formData.get('audience'), subject: formData.get('subject'), html: formData.get('html') })
  if ('error' in parsed) return failed(t(`email.errors.${parsed.error}`))
  const { audience, subject } = parsed.value
  const html = withUnsubscribe(parsed.value.html, t('email.unsubscribeLink'))

  try {
    if (formData.get('intent') === 'test') {
      await sendEmail({ to: admin.email, subject: `[${t('email.testTag')}] ${subject}`, html: previewHtml(html) })
      await logAdminAction(admin, 'test_email', null, { subject })
      return { error: null, success: t('email.testSent', { email: admin.email }) }
    }

    const recipients = pickRecipients(await listAdminUsers(), audience, new Date())
    if (recipients.length === 0) return failed(t('email.errors.noRecipients'))
    if ((await listBroadcasts(10)).some((broadcast) => isBroadcastBusy(broadcast.status))) return failed(t('email.errors.busy'))

    const segmentId = await freshCampaignSegment()
    const { imported } = await importContacts(recipientsCsv(recipients), segmentId)
    if (imported === 0) return failed(t('email.errors.noRecipients'))
    const broadcastId = await sendBroadcast({ segmentId, name: broadcastName(subject, t(`email.audiences.${audience}`)), subject, html })
    await logAdminAction(admin, 'send_email_campaign', null, { audience, recipients: imported, subject, broadcastId })
    refresh()
    return { error: null, success: t('email.sent', { count: imported }) }
  } catch (error) {
    console.error('[admin] email kampanye gagal:', describeError(error))
    if (error instanceof ConfigError) return failed(t('email.errors.noKey'))
    if (error instanceof ResendApiError && error.status > 0) return failed(t('email.errors.resend', { message: error.message }))
    return failed(t('email.errors.failed'))
  }
}
