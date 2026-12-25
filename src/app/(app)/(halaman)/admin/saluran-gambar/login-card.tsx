'use client'

import { ExternalLink, LoaderCircle } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useActionState, useEffect, useState } from 'react'
import { Notice } from '@/components/notice'
import type { Locale } from '@/i18n/locale-config'
import { formatShortDateTime } from '@/lib/format'
import type { GeminiLoginInfo } from '@/lib/gemini-login'
import type { FormState } from '../actions'
import { BUTTON, DANGER_BUTTON, FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'
import { deleteGeminiLoginAction, requestGeminiLoginAction, saveGeminiLoginAction } from './actions'

const INITIAL: FormState = { error: null, success: null }
const POLL_MS = 3_000

const active = (info: GeminiLoginInfo | null) => info?.status === 'berjalan' || Boolean(info?.requested)

/**
 * The Google account the worker signs in with by itself, the last sign-in's state, Login sekarang and Buka browser
 * VPS. While a sign-in is asked for or runs, the card follows it without a reload. The page remounts it (its `key`)
 * when its data changes, so `info` starts from the server's again.
 */
export function LoginCard({ initial }: { initial: GeminiLoginInfo | null }) {
  const t = useTranslations('admin')
  const router = useRouter()
  const [info, setInfo] = useState(initial)
  const busy = active(info)
  const [saved, save, saving] = useActionState(saveGeminiLoginAction, INITIAL)
  const [asked, ask, asking] = useActionState(requestGeminiLoginAction, INITIAL)
  const [removed, remove, removing] = useActionState(deleteGeminiLoginAction, INITIAL)

  useEffect(() => {
    if (!busy) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      try {
        const response = await fetch('/api/admin/login-gemini', { cache: 'no-store' })
        if (response.ok && !stopped) {
          const next = (await response.json()) as GeminiLoginInfo | null
          setInfo(next)
          if (!active(next)) {
            router.refresh()
            return
          }
        }
      } catch {
        // A missed poll is asked again on the next turn.
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS)
    }
    timer = setTimeout(poll, POLL_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [busy, router])

  const error = saved.error ?? asked.error ?? removed.error
  const success = removed.success ?? saved.success

  return (
    <div className="space-y-4">
      <LoginStatus info={info} />
      {error && <Notice tone="error">{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}

      <form action={ask} className="flex flex-wrap gap-2">
        <button type="submit" name="mode" value="otomatis" disabled={busy || asking || !info?.hasPassword} className={PRIMARY_BUTTON}>
          {t('imageChannels.login.loginNow')}
        </button>
        <button type="submit" name="mode" value="bantuan" disabled={busy || asking} className={BUTTON}>
          {t('imageChannels.login.remote')}
        </button>
      </form>
      <p className={HINT}>{t('imageChannels.login.remoteHint')}</p>

      <form action={save} className="space-y-3 border-t border-zinc-100 pt-4">
        <label className={LABEL}>
          <span>{t('imageChannels.login.email')}</span>
          <input name="email" type="email" required autoComplete="off" defaultValue={info?.email ?? ''} className={FIELD} />
        </label>
        <label className={LABEL}>
          <span>{t('imageChannels.login.password')}</span>
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            required={!info?.hasPassword}
            placeholder={info?.hasPassword ? t('imageChannels.login.passwordSaved') : ''}
            className={FIELD}
          />
        </label>
        <label className={LABEL}>
          <span>{t('imageChannels.login.totp')}</span>
          <input
            name="totp"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={info?.hasTotp ? t('imageChannels.login.passwordSaved') : ''}
            className={`${FIELD} font-mono`}
          />
          <span className={`block ${HINT}`}>{t('imageChannels.login.totpHint')}</span>
        </label>
        {info?.hasTotp && (
          <label className="flex items-center gap-2 text-sm text-zinc-700">
            <input type="checkbox" name="clearTotp" />
            {t('imageChannels.login.clearTotp')}
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
            {saving ? t('settings_form.saving') : t('imageChannels.login.save')}
          </button>
          {info?.email && (
            <button
              type="submit"
              formAction={remove}
              formNoValidate
              disabled={removing || busy}
              onClick={(event) => {
                if (!window.confirm(t('imageChannels.login.confirmDelete'))) event.preventDefault()
              }}
              className={DANGER_BUTTON}
            >
              {t('imageChannels.login.delete')}
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

function LoginStatus({ info }: { info: GeminiLoginInfo | null }) {
  const t = useTranslations('admin')
  const locale = useLocale() as Locale
  const time = (iso: string | null) => (iso ? formatShortDateTime(new Date(iso), locale) : '')
  if (!info?.email && !active(info)) return <p className="text-sm text-zinc-500">{t('imageChannels.login.noAccount')}</p>

  const account = info?.email && <p className="text-sm text-zinc-700">{t('imageChannels.login.account', { email: info.email })}</p>
  if (info?.requested && info.status !== 'berjalan') {
    return (
      <div className="space-y-2">
        {account}
        <Working text={t('imageChannels.login.status.menunggu')} />
      </div>
    )
  }
  if (info?.status === 'berjalan') {
    return (
      <div className="space-y-2">
        {account}
        <Working text={t(info.mode === 'bantuan' ? 'imageChannels.login.status.berjalanBantuan' : 'imageChannels.login.status.berjalan')} />
        {info.remote && (
          <div className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm">
            <a href={info.remote.link} target="_blank" rel="noreferrer" className={PRIMARY_BUTTON}>
              <ExternalLink size={16} aria-hidden="true" />
              {t('imageChannels.login.openRemote')}
            </a>
            <p className="text-zinc-700">{t('imageChannels.login.remotePassword', { password: info.remote.password })}</p>
            <p className={HINT}>{t('imageChannels.login.remoteUntil', { time: time(info.remote.until) })}</p>
          </div>
        )}
      </div>
    )
  }
  const status = info!.status
  const message = info!.message ?? '-'
  return (
    <div className="space-y-2">
      {account}
      {status === 'berhasil' && <Notice tone="success">{t('imageChannels.login.status.berhasil', { time: time(info!.succeededAt) })}</Notice>}
      {status === 'perlu_bantuan' && <Notice tone="warning">{t('imageChannels.login.status.perlu_bantuan', { message })}</Notice>}
      {status === 'gagal' && <Notice tone="error">{t('imageChannels.login.status.gagal', { message })}</Notice>}
      {status === 'diam' && <p className="text-sm text-zinc-700">{t('imageChannels.login.status.diam')}</p>}
      {info!.succeededAt && status !== 'berhasil' && <p className={HINT}>{t('imageChannels.login.lastSuccess', { time: time(info!.succeededAt) })}</p>}
    </div>
  )
}

function Working({ text }: { text: string }) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm font-medium text-zinc-800">
      <LoaderCircle size={16} className="shrink-0 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      {text}
    </p>
  )
}
