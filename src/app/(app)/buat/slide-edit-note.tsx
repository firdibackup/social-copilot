'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { CancelGenerationButton } from '@/components/cancel-generation-button'
import { STORAGE_CLEANUP_HREF } from '@/components/storage-full'
import type { EditErrorCode, SlideEdit } from '@/lib/slide-edit-options'

/** Most revisions take under a minute and a half. */
const SLOW_MS = 120_000
/** Where the owner goes when trying again can't help. */
const WAY_OUT: Partial<Record<EditErrorCode, { href: string; label: 'plans' | 'cleanup' }>> = {
  quota: { href: '/langganan', label: 'plans' },
  trial: { href: '/langganan', label: 'plans' },
  storage: { href: STORAGE_CLEANUP_HREF, label: 'cleanup' },
}
/** The slide or the post moved on, so the same revision would be refused again. */
const FINAL: ReadonlySet<EditErrorCode> = new Set(['changed', 'locked'])

function watchConnection(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

/** Under a slide whose revision runs or failed: how it goes, why it failed and what the owner can do. */
export function SlideEditNote({ edit, slide, cancelling, onCancel, onRetry, onDismiss }: {
  edit: SlideEdit
  slide: number
  cancelling: boolean
  onCancel: () => void
  onRetry: () => void
  onDismiss: () => void
}) {
  const t = useTranslations('editor.slideEdits')
  const online = useSyncExternalStore(watchConnection, () => navigator.onLine, () => true)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), Math.max(0, Date.parse(edit.createdAt) + SLOW_MS - Date.now()))
    return () => clearTimeout(timer)
  }, [edit.createdAt])

  if (edit.status === 'active') {
    return (
      <div className="flex items-start gap-3 border-b border-hairline bg-zinc-50 px-3 py-2.5">
        <p role="status" className="min-w-0 flex-1 text-xs leading-relaxed text-ink-muted">
          <span className="block font-medium text-ink">{t(!online ? 'offline' : slow ? 'slow' : 'running', { n: slide })}</span>
          {online && t('leave')}
        </p>
        <CancelGenerationButton label={t('cancel')} onClick={onCancel} pending={cancelling} />
      </div>
    )
  }

  const code = edit.errorCode ?? 'server'
  const wayOut = WAY_OUT[code]
  return (
    <div role="alert" className="space-y-2 border-b border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-800">
      <p>
        <span className="block font-medium">{t('failed', { n: slide })}</span>
        {t(`error.${code}`)}
      </p>
      {edit.instruction && <p className="line-clamp-2 break-words">{t('instruction', { text: edit.instruction })}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {!FINAL.has(code) && (
          <button type="button" onClick={onRetry} className="min-h-9 rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white hover:bg-accent-deep">
            {t('retry')}
          </button>
        )}
        <button type="button" onClick={onDismiss} className="min-h-9 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm text-red-700 hover:bg-red-100">
          {t('dismiss')}
        </button>
        {wayOut && <Link href={wayOut.href} className="font-medium underline underline-offset-2 hover:text-red-950">{t(wayOut.label)}</Link>}
      </div>
    </div>
  )
}
