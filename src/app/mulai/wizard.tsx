'use client'

import { useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Compass, TriangleAlert } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { CarouselyLogo } from '@/components/brand-mark'
import { PackShowcase } from '@/components/pack-showcase'
import { InstagramIcon } from '@/components/instagram-icon'
import { LocaleToggle } from '@/components/locale-toggle'
import { Notice } from '@/components/notice'
import { TRIAL_CHAT_MESSAGES, TRIAL_CONTENTS_CONNECTED } from '@/lib/billing-options'
import {
  CAPTION_LANGUAGES,
  GOALS,
  HANDLERS,
  POSTS_LAST_MONTH,
  POSTS_PER_WEEK_CHOICES,
  REFERRAL_MAX_LENGTH,
  REFERRAL_SOURCES,
  SKILL_LEVELS,
  WEBSITE_MAX_LENGTH,
  parseWebsite,
  type OnboardingAnswers,
} from '@/lib/onboarding-options'
import { firstOpenStep, isAnswered, stepsFor, type WizardStep } from '@/lib/onboarding-steps'
import { brandReadyAction, saveOnboardingAction } from './actions'
import { LookStep } from './look-step'

const FIELD =
  'block w-full rounded-xl border border-hairline bg-white px-4 py-3 text-base text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent'
const PRIMARY =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-ink px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-zinc-800 disabled:opacity-50'
const SECONDARY =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-hairline bg-white px-5 py-3 text-sm font-medium text-ink transition-colors hover:border-zinc-300 disabled:opacity-50'
const GHOST =
  'inline-flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-medium text-ink-muted transition-colors hover:bg-zinc-100 hover:text-ink disabled:opacity-50'

const INSTAGRAM_LOGIN_HREF = '/api/auth/instagram/start'
/** How long the last screen waits for the brand fill before it moves on anyway. */
const READY_WAIT_MS = 45_000
const READY_POLL_MS = 3_000

export interface WizardExtras {
  /** The connected account's profile picture. */
  avatarUrl: string | null
  /** The Instagram account the user logged in with, when they did. */
  connected: string | null
  /** The Instagram login was tried and failed. */
  loginFailed: boolean
}

export function Wizard({ initial, extras }: { initial: OnboardingAnswers; extras: WizardExtras }) {
  const t = useTranslations('onboarding')
  const router = useRouter()
  const connected = extras.connected !== null
  const [answers, setAnswers] = useState<OnboardingAnswers>(initial)
  const [step, setStep] = useState<WizardStep>(() => firstOpenStep(initial, connected))
  const [error, setError] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const steps = stepsFor(connected)
  const index = Math.max(0, steps.indexOf(step))
  const answered = isAnswered(step, answers)

  function go(next: WizardStep) {
    setStep(next)
    setError(null)
    // The new question is announced and Enter keeps working from it.
    requestAnimationFrame(() => heading.current?.focus())
  }

  /** Kept as the user goes, so a closed tab loses nothing; a failure here only matters at the end. */
  function keep(next: OnboardingAnswers, reached: WizardStep) {
    void saveOnboardingAction(next, false, reached).catch(() => undefined)
  }

  function advance(next: OnboardingAnswers = answers) {
    const target = steps[Math.min(steps.length - 1, steps.indexOf(step) + 1)]
    setAnswers(next)
    keep(next, target)
    go(target)
  }

  /** A tapped choice is the answer: it moves on by itself. */
  function choose<K extends keyof OnboardingAnswers>(field: K, value: OnboardingAnswers[K]) {
    const next = { ...answers, [field]: value }
    setAnswers(next)
    window.setTimeout(() => advance(next), 160)
  }

  function forward(event?: FormEvent) {
    event?.preventDefault()
    if (!answered) return
    if (step === 'website') {
      const website = parseWebsite(answers.website)
      if (website === null) {
        setError(t('errors.website'))
        return
      }
      advance({ ...answers, website })
      return
    }
    advance()
  }

  const title = t(`flow.${step}.title`)
  const hint = t(`flow.${step}.hint`, { contents: TRIAL_CONTENTS_CONNECTED, chats: TRIAL_CHAT_MESSAGES })

  if (step === 'done') {
    return (
      <Shell index={index} total={steps.length}>
        <Finishing answers={answers} avatarUrl={extras.avatarUrl} onBack={() => go(steps[Math.max(0, steps.length - 2)])} onDone={(href) => router.push(href)} />
      </Shell>
    )
  }

  return (
    <Shell index={index} total={steps.length}>
      <form onSubmit={forward} className="flex flex-1 flex-col">
        <div key={step} className="mx-auto w-full max-w-xl flex-1 animate-fade-in px-5 py-10 sm:py-16">
          <p className="text-sm font-medium text-accent">
            {index + 1} / {steps.length}
          </p>
          <h1 ref={heading} tabIndex={-1} className="mt-2 text-2xl font-semibold tracking-tight text-balance text-ink outline-none sm:text-3xl">
            {title}
          </h1>
          <p className="mt-2 text-pretty text-ink-muted">{hint}</p>

          <div className="mt-8 space-y-5">
            {step === 'instagram' && <InstagramLogin failed={extras.loginFailed} />}

            {step === 'goal' && (
              <Choices label={title} options={GOALS} value={answers.goal} text={(id) => t(`flow.goal.options.${id}`)} onPick={(id) => choose('goal', id)} />
            )}
            {step === 'website' && (
              <input autoFocus value={answers.website} onChange={(event) => { setAnswers({ ...answers, website: event.target.value }); setError(null) }}
                maxLength={WEBSITE_MAX_LENGTH} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                placeholder={t('flow.website.placeholder')} aria-label={title} className={FIELD} />
            )}
            {step === 'language' && (
              <Choices label={title} options={CAPTION_LANGUAGES} value={answers.captionLanguage} columns={3}
                text={(id) => t(`flow.language.options.${id}`)} onPick={(id) => choose('captionLanguage', id)} />
            )}
            {step === 'style' && (
              // A style alone answers it; a design may follow, so the step waits for Lanjut.
              <PackShowcase designStyle={answers.designStyle} templatePack={answers.templatePack} onChange={(choice) => setAnswers({ ...answers, ...choice })} />
            )}
            {step === 'look' && <LookStep answers={answers} onChange={(patch) => setAnswers({ ...answers, ...patch })} />}
            {step === 'posts' && (
              <Choices label={title} options={POSTS_PER_WEEK_CHOICES} value={answers.postsPerWeek}
                text={(count) => t('wizard.posts', { count })} onPick={(count) => choose('postsPerWeek', count)} />
            )}
            {step === 'frequency' && (
              <Choices label={title} options={POSTS_LAST_MONTH} value={answers.postsLastMonth}
                text={(id) => t(`flow.frequency.options.${id}`)} onPick={(id) => choose('postsLastMonth', id)} />
            )}
            {step === 'handler' && (
              <Choices label={title} options={HANDLERS} value={answers.handler} text={(id) => t(`flow.handler.options.${id}`)} onPick={(id) => choose('handler', id)} />
            )}
            {step === 'skill' && (
              <Choices label={title} options={SKILL_LEVELS} value={answers.skillLevel} text={(id) => t(`flow.skill.options.${id}`)} onPick={(id) => choose('skillLevel', id)} />
            )}
            {step === 'referral' && (
              <ReferralStep value={answers.referralSource} onChange={(referralSource) => setAnswers({ ...answers, referralSource })}
                onPick={(referralSource) => choose('referralSource', referralSource)} />
            )}
          </div>

          {error && (
            <div className="mt-6">
              <Notice tone="error">{error}</Notice>
            </div>
          )}
        </div>

        {/* The login step has no way on but the login itself. */}
        {step !== 'instagram' && (
          <footer className="sticky bottom-0 border-t border-hairline bg-bg/90 backdrop-blur">
            <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-5 py-3">
              <button type="button" onClick={() => index > 0 && go(steps[index - 1])} disabled={index === 0} className={GHOST}>
                <ArrowLeft size={16} aria-hidden="true" />
                {t('wizard.back')}
              </button>
              <div className="flex items-center gap-3">
                {step === 'website' && (
                  <button type="button" onClick={() => advance({ ...answers, website: '' })} className={GHOST}>
                    {t('wizard.skip')}
                  </button>
                )}
                {/* Skipping keeps what the system chose: the colours from Instagram and the design style's fonts. */}
                {step === 'look' && (
                  <button type="button" onClick={() => advance({ ...answers, colors: [], headingFont: '', bodyFont: '' })} className={GHOST}>
                    {t('wizard.skip')}
                  </button>
                )}
                <button type="submit" disabled={!answered} className={PRIMARY}>
                  {t('wizard.next')}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          </footer>
        )}
      </form>
    </Shell>
  )
}


function Shell({ index, total, children }: { index: number; total: number; children: ReactNode }) {
  const t = useTranslations('onboarding')
  return (
    <div className="fixed inset-0 flex flex-col overflow-y-auto bg-bg">
      <header className="sticky top-0 z-10 border-b border-hairline bg-bg/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-4 px-5">
          <CarouselyLogo />
          <LocaleToggle variant="landing" className="ml-auto" />
        </div>
        <div className="h-0.5 bg-hairline" role="progressbar" aria-label={t('wizard.progress')} aria-valuemin={1} aria-valuemax={total} aria-valuenow={index + 1}>
          <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${((index + 1) / total) * 100}%` }} />
        </div>
      </header>
      {children}
    </div>
  )
}

/**
 * The first step: the Instagram login, which cannot be skipped. What Carousely reads from the account, and how to tell
 * a business or creator account (Instagram's login takes only those).
 */
function InstagramLogin({ failed }: { failed: boolean }) {
  const t = useTranslations('onboarding')
  const bold = (chunks: ReactNode) => <strong className="font-semibold">{chunks}</strong>
  return (
    <>
      {failed && <Notice tone="warning">{t('flow.instagram.loginFailed')}</Notice>}
      <div className="rounded-2xl border border-accent/30 bg-accent/5 p-4">
        <p className="font-medium text-ink">{t('flow.instagram.calloutTitle')}</p>
        <ul className="mt-2 space-y-1.5 text-sm text-ink">
          {(['readStrategy', 'readDesign', 'bonusPublish'] as const).map((key) => (
            <li key={key} className="flex gap-2">
              <Check size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
              {t(`flow.instagram.${key}`)}
            </li>
          ))}
        </ul>
      </div>
      <a href={INSTAGRAM_LOGIN_HREF} className={`${PRIMARY} w-full`}>
        <InstagramIcon width={16} height={16} aria-hidden="true" />
        {t('flow.instagram.login')}
      </a>
      <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <p className="flex items-center gap-2 text-base font-semibold">
          <TriangleAlert size={18} className="shrink-0 text-amber-600" aria-hidden="true" />
          {t('flow.instagram.accountTitle')}
        </p>
        <p className="mt-2 text-pretty">{t('flow.instagram.accountPersonal')}</p>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {(['accountStep1', 'accountStep2', 'accountStep3'] as const).map((key) => (
            <li key={key}>{t.rich(`flow.instagram.${key}`, { b: bold })}</li>
          ))}
        </ol>
        <p className="mt-3 border-t border-amber-200 pt-3 text-pretty">{t.rich('flow.instagram.accountReady', { b: bold })}</p>
      </div>
    </>
  )
}


function Avatar({ url, name, large = false }: { url: string | null; name: string; large?: boolean }) {
  const size = large ? 'size-20 text-2xl' : 'size-12 text-lg'
  if (!url) {
    return (
      <span className={`flex ${size} shrink-0 items-center justify-center rounded-full bg-accent/10 font-semibold text-accent`} aria-hidden="true">
        {name.replace(/^@/, '').charAt(0).toUpperCase() || '?'}
      </span>
    )
  }
  // A signed link to our own storage, shown once: next/image would need that host configured.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt="" className={`${size} shrink-0 rounded-full border border-hairline object-cover`} />
}

interface ChoicesProps<T extends string | number> {
  label: string
  options: readonly T[]
  value: string | number
  text: (option: T) => string
  onPick: (option: T) => void
  columns?: 2 | 3
}

/** The answers of a one-tap question, as large cards. */
function Choices<T extends string | number>({ label, options, value, text, onPick, columns = 2 }: ChoicesProps<T>) {
  return (
    <div role="radiogroup" aria-label={label} className={`grid grid-cols-1 gap-3 ${columns === 3 ? 'sm:grid-cols-3' : 'min-[360px]:grid-cols-2'}`}>
      {options.map((option) => (
        <OptionCard key={option} selected={value === option} onSelect={() => onPick(option)} label={text(option)} />
      ))}
    </div>
  )
}

const isReadySource = (value: string) => (REFERRAL_SOURCES as readonly string[]).includes(value)

/** A ready source is the answer and moves on by itself; "Lainnya" waits for the user's own words. */
function ReferralStep({ value, onChange, onPick }: { value: string; onChange: (value: string) => void; onPick: (value: string) => void }) {
  const t = useTranslations('onboarding')
  // "Lainnya" stays chosen even while its text is still empty.
  const [other, setOther] = useState(value !== '' && !isReadySource(value))
  const [otherText, setOtherText] = useState(other ? value : '')

  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label={t('wizard.source')} className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-3">
        {REFERRAL_SOURCES.map((source) => (
          <OptionCard
            key={source}
            selected={!other && value === source}
            onSelect={() => {
              setOther(false)
              onPick(source)
            }}
            label={t(`sources.${source}`)}
          />
        ))}
        <OptionCard
          selected={other}
          onSelect={() => {
            setOther(true)
            onChange(otherText)
          }}
          label={t('wizard.other')}
        />
      </div>
      {other && (
        <label className="block animate-fade-in space-y-1.5">
          <span className="text-sm font-medium text-ink">{t('wizard.where')}</span>
          <input
            autoFocus
            value={otherText}
            onChange={(event) => {
              setOtherText(event.target.value)
              onChange(event.target.value)
            }}
            maxLength={REFERRAL_MAX_LENGTH}
            placeholder={t('wizard.sourcePlaceholder')}
            className={FIELD}
          />
        </label>
      )}
    </div>
  )
}

function OptionCard({ selected, onSelect, label }: { selected: boolean; onSelect: () => void; label: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`relative flex min-h-20 items-center justify-center rounded-xl border bg-white px-4 py-5 text-center font-medium text-balance text-ink transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        selected ? 'border-accent ring-1 ring-accent' : 'border-hairline hover:border-zinc-300'
      }`}
    >
      {label}
      {selected && <Check size={16} className="absolute top-3 right-3 text-accent" aria-hidden="true" />}
    </button>
  )
}

interface FinishingProps {
  answers: OnboardingAnswers
  avatarUrl: string | null
  onBack: () => void
  onDone: (href: string) => void
}

/** The last screen: saves, lets Mimo read the brand, and moves on to the first free carousel. */
function Finishing({ answers, avatarUrl, onBack, onDone }: FinishingProps) {
  const t = useTranslations('onboarding')
  const [next, setNext] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [shown, setShown] = useState(1)
  const lines = ['profile', 'strategy', 'ready'] as const

  useEffect(() => {
    let live = true
    void (async () => {
      const result = await saveOnboardingAction(answers, true).catch(() => ({ error: t('wizard.failed') }))
      if (!live) return
      if ('error' in result) {
        setError(result.error)
        return
      }
      setNext(result.next)
      const until = Date.now() + READY_WAIT_MS
      while (live && Date.now() < until) {
        await new Promise((resolve) => window.setTimeout(resolve, READY_POLL_MS))
        if (await brandReadyAction().catch(() => true)) break
      }
      if (live) onDone(result.next)
    })()
    return () => {
      live = false
    }
    // Once per try, for the answers the user finished with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt])

  useEffect(() => {
    const timer = window.setInterval(() => setShown((count) => Math.min(lines.length, count + 1)), 4_000)
    return () => window.clearInterval(timer)
  }, [lines.length])

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 animate-fade-in flex-col items-center px-5 py-12 text-center sm:py-20">
      <Avatar url={avatarUrl} name={answers.name || answers.igUsername || 'C'} large />
      <h1 className="mt-6 text-2xl font-semibold tracking-tight text-balance text-ink sm:text-3xl">{t('flow.done.title')}</h1>
      <p className="mt-2 text-pretty text-ink-muted">{t('flow.done.hint', { contents: TRIAL_CONTENTS_CONNECTED, chats: TRIAL_CHAT_MESSAGES })}</p>
      {error ? (
        <div className="mt-8 w-full space-y-4 text-left">
          <Notice tone="error">{error}</Notice>
          <div className="flex justify-center gap-3">
            <button type="button" onClick={onBack} className={SECONDARY}>{t('wizard.back')}</button>
            <button type="button" onClick={() => { setError(null); setAttempt((count) => count + 1) }} className={PRIMARY}>{t('flow.done.retry')}</button>
          </div>
        </div>
      ) : (
        <>
          <ul className="mt-8 w-full max-w-sm space-y-3 text-left" aria-live="polite">
            {lines.slice(0, shown).map((line, position) => (
              <li key={line} className="flex animate-fade-in items-center gap-3 text-ink">
                {position < shown - 1
                  ? <Check size={18} className="shrink-0 text-emerald-600" aria-hidden="true" />
                  : <span className="size-[18px] shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent" aria-hidden="true" />}
                {t(`flow.done.lines.${line}`)}
              </li>
            ))}
          </ul>
          {/* While the brand is being learnt: where to learn the app (a new tab, so this screen keeps working). */}
          <div className="mt-8 w-full max-w-sm rounded-2xl border border-accent/25 bg-lavender/50 p-4 text-left">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink"><Compass size={16} aria-hidden="true" className="text-accent" />{t('flow.done.learn.title')}</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">{t('flow.done.learn.body')}</p>
            <a href="/panduan" target="_blank" rel="noopener" className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-accent-deep underline-offset-4 hover:underline">
              {t('flow.done.learn.guide')}
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
          <button type="button" onClick={() => next && onDone(next)} disabled={!next} className={`${PRIMARY} mt-8`}>
            {t('flow.done.start')}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  )
}
