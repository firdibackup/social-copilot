'use client'

import { useTranslations } from 'next-intl'

import Link from 'next/link'
import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { LoadingState } from '@/components/loading-state'
import { Notice } from '@/components/notice'
import { isUuid } from '@/lib/params'
import { MimoChat } from './chat'
import { SessionList } from './session-list'
import { useMimoScope } from './mimo-provider'
import { conversationQuery, mimoSupportQuery, NEW_CHAT_HREF, resumesLatest, sessionsQuery } from './mimo-query'

export function MimoWorkspace() {
  const t = useTranslations('mimo.workspace')
  const params = useSearchParams()
  const { scope } = useMimoScope()
  const id = params.get('sesi') ?? ''
  const valid = isUuid(id)
  const showList = params.get('riwayat') === '1'
  const sessions = useQuery(sessionsQuery(scope))
  const support = useQuery(mimoSupportQuery(scope))
  const conversation = useQuery({ ...conversationQuery(scope, id), enabled: valid })
  const resume = resumesLatest(params)
  const latest = resume ? sessions.data?.[0]?.id : undefined
  useEffect(() => {
    if (!latest) return
    const next = new URLSearchParams(window.location.search)
    next.set('sesi', latest)
    window.history.replaceState(null, '', `/mimo?${next}`)
  }, [latest])
  // Without this the empty chat flashes before the newest conversation opens.
  const opening = resume && (sessions.isPending || Boolean(latest))
  const detailError = support.error || (valid && conversation.error)
  const missing = id && (!valid || (conversation.data && !conversation.data.session))
  const retry = () => { void support.refetch(); if (valid) void conversation.refetch() }

  return (
    <div className="flex h-full min-h-0">
      <div className={`${showList ? 'flex' : 'hidden md:flex'} min-h-0 w-full shrink-0 flex-col md:w-[280px] md:border-r md:border-hairline`}>
        {sessions.error && <div className="p-4"><Notice tone="warning">{t('historyError')} <button className="underline" onClick={() => void sessions.refetch()}>{t('retry')}</button></Notice></div>}
        {sessions.data ? <SessionList sessions={sessions.data} activeId={valid ? id : null} now={new Date()} className="flex" />
          : !sessions.error && <LoadingState variant="list" label={t('loadingHistory')} className="p-4" />}
      </div>
      <section aria-label={t('conversation')} className={`${showList ? 'hidden md:flex' : 'flex'} min-h-0 min-w-0 flex-1 flex-col`}>
        {detailError && <div className="p-4"><Notice tone="warning">{t('conversationError')} <button className="underline" onClick={retry}>{t('retry')}</button></Notice></div>}
        {missing ? <div className="p-6"><Notice tone="error">{t('missing')} <Link href={NEW_CHAT_HREF} className="underline">{t('new')}</Link></Notice></div>
          : opening || !support.data || (valid && !conversation.data) ? (!detailError && <LoadingState variant="list" className="p-6" label={t('loadingConversation')} />)
            : <MimoChat sessionId={valid ? id : null} messages={valid ? conversation.data!.messages : []} activeJob={valid ? conversation.data!.activeJob : null} {...support.data} />}
      </section>
    </div>
  )
}
