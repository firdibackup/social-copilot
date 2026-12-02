'use client'

import { useLocale, useTranslations } from 'next-intl'
import { ExternalLink, RefreshCw } from 'lucide-react'
import { useState, useTransition, type FormEvent } from 'react'
import { Notice } from '@/components/notice'
import { canRequest, type EditorialReference } from '@/lib/editorial-options'
import { DEFAULT_TIMEZONE } from '@/lib/format'
import { requestEditorialAction } from './actions'
import { BUTTON, CARD, FIELD, PRIMARY_BUTTON } from './brand-form'
import { SyncRefresher } from './sync-refresher'

/**
 * Brand › Akun acuan tulisan: the niche account whose captions the script writer and Cari Ide learn patterns from,
 * what was learned, and the owner's way to name another account or read the same one again.
 */
export function EditorialCard({ reference }: { reference: EditorialReference | null }) {
  const t = useTranslations('brand.editorial')
  const locale = useLocale()
  const [username, setUsername] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const busy = reference?.status === 'pending' || reference?.status === 'running'
  // A first render without a clock is fine here: the server re-checks the daily limit.
  const allowed = canRequest(reference, new Date())
  const number = new Intl.NumberFormat(locale === 'en' ? 'en' : 'id', { notation: 'compact', maximumFractionDigits: 1 })
  // In WIB on the server and in the browser alike: in the browser's own zone a read in the evening (UTC) showed
  // another day than the server's HTML, React error #418.
  const readDate = reference?.fetchedAt?.toLocaleDateString(locale === 'en' ? 'en' : 'id', { day: 'numeric', month: 'short', year: 'numeric', timeZone: DEFAULT_TIMEZONE })

  function request(value: string) {
    setError(null)
    startTransition(async () => {
      const failure = await requestEditorialAction(value).catch(() => t('failed'))
      if (failure) setError(failure)
      else setUsername('')
    })
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (username.trim()) request(username)
  }

  return (
    <section aria-labelledby="akun-acuan-tulisan" className={CARD}>
      <div className="space-y-1">
        <h2 id="akun-acuan-tulisan" className="text-lg font-semibold tracking-tight text-zinc-900">{t('title')}</h2>
        <p className="max-w-2xl text-sm text-zinc-500">{t('hint')}</p>
      </div>

      {busy && <Notice tone="success">{t('busy')}<SyncRefresher /></Notice>}
      {!reference && <p className="text-sm text-zinc-500">{t('empty')}</p>}
      {reference?.status === 'failed' && <Notice tone="warning">{t('failedRun')}</Notice>}
      {reference?.status === 'none' && <Notice tone="warning">{reference.reason || t('none')}</Notice>}

      {reference?.status === 'ready' && reference.username && (
        <div className="space-y-3">
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-zinc-900">
            <a href={`https://www.instagram.com/${reference.username}/`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline">
              @{reference.username}<ExternalLink size={13} aria-hidden="true" />
            </a>
            {reference.followers !== null && <span className="text-zinc-500">{t('followers', { count: number.format(reference.followers) })}</span>}
            {readDate && <span className="text-zinc-500">· {t('read', { date: readDate })}</span>}
          </p>
          {reference.reason && <p className="text-sm text-zinc-600">{reference.reason}</p>}
          <details className="rounded-lg border border-zinc-200 p-3 text-sm">
            <summary className="cursor-pointer font-medium text-zinc-900">{t('patterns', { count: reference.examples.length })}</summary>
            <ol className="mt-3 space-y-3">
              {reference.examples.map((example, index) => (
                <li key={example.permalink ?? index} className="space-y-1 text-zinc-700">
                  <p className="font-medium text-zinc-900">
                    {t('example', { number: index + 1 })}
                    {example.permalink && <a href={example.permalink} target="_blank" rel="noreferrer" className="ml-2 text-xs font-normal text-zinc-500 underline">{t('open')}</a>}
                  </p>
                  {example.angle && <p><span className="text-zinc-500">{t('idea')}</span> {example.angle}</p>}
                  <p><span className="text-zinc-500">{t('hook')}</span> {example.hook}</p>
                  <p><span className="text-zinc-500">{t('structure')}</span> {example.structure.join(' → ')}</p>
                  <p><span className="text-zinc-500">{t('cta')}</span> {example.cta}</p>
                  <p><span className="text-zinc-500">{t('pattern')}</span> {example.pattern}</p>
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}

      {reference && reference.candidates.length > 0 && reference.status !== 'ready' && (
        <ul className="space-y-1 text-sm text-zinc-600">
          {reference.candidates.map((candidate) => (
            <li key={candidate.username}>@{candidate.username}: {candidate.reason}</li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <label className="block flex-1 space-y-1 text-sm font-medium text-zinc-900">
          {t('change')}
          <input value={username} onChange={(event) => setUsername(event.target.value)} placeholder={t('placeholder')}
            autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={120} disabled={busy || pending || !allowed} className={FIELD} />
        </label>
        <button type="submit" disabled={!username.trim() || busy || pending || !allowed} className={PRIMARY_BUTTON}>{t('use')}</button>
        <button type="button" onClick={() => request('')} disabled={busy || pending || !allowed} className={BUTTON}>
          <RefreshCw size={15} aria-hidden="true" />
          {reference?.username ? t('refresh') : t('search')}
        </button>
      </form>
      {!allowed && !busy && <p className="text-xs text-zinc-500">{t('daily')}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  )
}
