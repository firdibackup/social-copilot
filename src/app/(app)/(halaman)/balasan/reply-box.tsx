'use client'

import { useTranslations } from 'next-intl'
import { startTransition, useOptimistic } from 'react'

import { Notice } from '@/components/notice'
import { REPLY_MAX_LENGTH, type DmPlatform } from '@/lib/inbox-rules'
import { draftDmReply, sendReply } from './actions'
import { Composer } from './composer'

interface ReplyBoxProps {
  igsid: string
  platform: DmPlatform
  windowOpen: boolean
  brand: { name: string; logoUrl: string | null }
}

export function ReplyBox({ igsid, platform, windowOpen, brand }: ReplyBoxProps) {
  const t = useTranslations('inbox.replyBox')
  // Shown until the page's data with the stored message is in, so the bubble never blinks out.
  const [sending, addSending] = useOptimistic<string[], string>([], (texts, next) => [...texts, next])
  if (!windowOpen) {
    return (
      <Notice tone="warning">
        {t(platform === 'tiktok' ? 'tiktokWindowClosed' : 'itSBeenOver24HoursSinceTheCustomer')}
        </Notice>
    )
  }

  const send = (text: string) =>
    new Promise<string | null>((resolve, reject) => {
      startTransition(async () => {
        addSending(text.trim())
        await sendReply(igsid, text).then(resolve, reject)
      })
    })

  return (
    <div className="space-y-3">
      {sending.map((text, index) => (
        <div key={index} className="flex justify-end pr-1">
          <div className="max-w-[80%] rounded-2xl rounded-br-md bg-accent px-3 py-2 text-sm whitespace-pre-line text-white opacity-70">
            <p>{text}</p>
            <p role="status" className="mt-1 text-[11px]">{t('sending')}</p>
          </div>
        </div>
      ))}
      <Composer
        placeholder={t('writeADm')}
        maxLength={REPLY_MAX_LENGTH}
        brand={brand}
        send={send}
        draft={(text) => draftDmReply(igsid, text)}
        instant
      />
    </div>
  )
}
