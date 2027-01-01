'use client'

import { Check, LoaderCircle } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useActionState, useEffect, useState } from 'react'
import { Notice } from '@/components/notice'
import type { CookieProgress } from '@/lib/image-channel-options'
import { FIELD, HINT, LABEL, PRIMARY_BUTTON } from '../ui'
import { saveGeminiCookieAction, type CookieFormState } from './actions'

const INITIAL: CookieFormState = { error: null, success: null }
const POLL_MS = 3_000
/** The worker looks every minute and the sign-in check takes up to another; past this something is off. */
const GIVE_UP_MS = 5 * 60_000

/** Pastes a new cookie. The field is never filled back: the cookie is a password to the Google account. */
export function CookieForm() {
  const t = useTranslations('admin')
  const [state, action, saving] = useActionState(saveGeminiCookieAction, INITIAL)

  return (
    <form action={action} className="space-y-3">
      <label className={LABEL}>
        <span>{t('imageChannels.cookie.label')}</span>
        <textarea
          name="cookie"
          rows={3}
          required
          autoComplete="off"
          spellCheck={false}
          placeholder="__Secure-1PSID=…; __Secure-1PSIDTS=…; …"
          className={`${FIELD} font-mono text-xs [-webkit-text-security:disc]`}
        />
      </label>
      <p className={HINT}>{t('imageChannels.cookie.hint')}</p>
      {state.error && <Notice tone="error">{state.error}</Notice>}
      {state.version && <CookieSteps key={state.version} version={state.version} />}
      <button type="submit" disabled={saving} className={PRIMARY_BUTTON}>
        {saving ? t('settings_form.saving') : t('imageChannels.cookie.save')}
      </button>
    </form>
  )
}

type Shown = CookieProgress | { step: 'lama' }

/** Follows a saved cookie until the worker has applied it and Google answered, then reloads the page's cards. */
function CookieSteps({ version }: { version: number }) {
  const t = useTranslations('admin')
  const router = useRouter()
  const [shown, setShown] = useState<Shown>({ step: 'menunggu' })
  const [seconds, setSeconds] = useState(0)
  const done = shown.step === 'masuk' || shown.step === 'gagal' || shown.step === 'lama'

  useEffect(() => {
    if (done) return
    const started = Date.now()
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1_000)
    const poll = async () => {
      let next: Shown | null = null
      try {
        const response = await fetch(`/api/admin/cookie-gemini?versi=${version}`, { cache: 'no-store' })
        if (response.ok) next = (await response.json()) as CookieProgress
      } catch {
        // A missed poll is asked again on the next turn.
      }
      if (stopped) return
      if (next?.step !== 'masuk' && next?.step !== 'gagal' && Date.now() - started >= GIVE_UP_MS) next = { step: 'lama' }
      if (next) setShown(next)
      if (next?.step === 'masuk' || next?.step === 'gagal' || next?.step === 'lama') router.refresh()
      else timer = setTimeout(poll, POLL_MS)
    }
    timer = setTimeout(poll, POLL_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
      clearInterval(tick)
    }
  }, [done, version, router])

  if (shown.step === 'masuk') return <Notice tone="success">{t('imageChannels.cookie.progress.masuk')}</Notice>
  if (shown.step === 'gagal') {
    return (
      <Notice tone="error">
        <strong>{t('imageChannels.cookie.progress.gagal', { kind: t(`imageChannels.kinds.${shown.kind}`) })}</strong> {t(`imageChannels.errors.${shown.kind}`)}
      </Notice>
    )
  }
  if (shown.step === 'lama') return <Notice tone="warning">{t('imageChannels.cookie.progress.lama')}</Notice>

  const steps = ['disimpan', 'menunggu', 'mengecek'] as const
  const current = steps.indexOf(shown.step)
  return (
    <div role="status" className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 px-4 py-3 text-sm">
      <ol className="space-y-1.5">
        {steps.map((step, index) => (
          <li key={step} className={`flex items-center gap-2 ${index > current ? 'text-zinc-400' : 'text-zinc-800'}`}>
            {index < current ? (
              <Check size={16} className="shrink-0 text-emerald-600" aria-hidden="true" />
            ) : index === current ? (
              <LoaderCircle size={16} className="shrink-0 animate-spin text-zinc-700 motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <span className="size-4 shrink-0 rounded-full border border-zinc-300" aria-hidden="true" />
            )}
            <span className={index === current ? 'font-medium' : undefined}>{t(`imageChannels.cookie.progress.${step}`)}</span>
          </li>
        ))}
      </ol>
      <p className="text-xs text-zinc-500">{t('imageChannels.cookie.progress.elapsed', { seconds })}</p>
    </div>
  )
}
