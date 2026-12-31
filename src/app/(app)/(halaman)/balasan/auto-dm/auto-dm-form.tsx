'use client'

import { useTranslations } from 'next-intl'
import { Play, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { DM_PLATFORM_NAMES, DmPlatformIcon } from '@/components/dm-platform-icon'
import { Notice } from '@/components/notice'
import { DEFAULT_NOT_FOLLOW_TEXT, forPlatform, NAME_MAX_LENGTH, normalizeRule, type AutoDmRuleInput } from '@/lib/auto-dm-rules'
import { DM_PLATFORMS, type DmPlatform } from '@/lib/inbox-rules'
import { listRulePostsAction, saveAutoDmRuleAction, type RulePost } from '../auto-dm-actions'
import { FIELD, Segmented, usePlaceholders } from './fields'
import { flowProblems, type StepId } from './flow'
import { FlowSteps, type SetField } from './flow-steps'
import { PhonePreview, usePreview } from './phone-preview'

export interface TikTokChoice {
  connected: boolean
  name: string | null
}

interface AutoDmFormProps {
  /** Null for a new rule. */
  ruleId: string | null
  initial: AutoDmRuleInput
  /** "Buat Auto DM", or the rule's name. */
  title: string
  username: string
  avatarUrl: string | null
  /** Null while this user isn't offered TikTok. */
  tiktok: TikTokChoice | null
}

const PLATFORMS = DM_PLATFORMS.map((value) => ({ value, label: DM_PLATFORM_NAMES[value], icon: <DmPlatformIcon platform={value} /> }))

const BACK = '/balasan#aturan-auto-dm'

const PILL = 'inline-flex min-h-11 md:min-h-9 cursor-pointer items-center justify-center rounded-full px-4 text-sm font-medium disabled:cursor-not-allowed'
const PILL_QUIET = `${PILL} border border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50`
const PILL_DARK = `${PILL} bg-zinc-900 text-white hover:bg-zinc-800 disabled:bg-zinc-400`

/** Buat or Ubah Auto DM: the flow step by step on the left, a phone to try it in beside it (in a sheet on phones). */
export function AutoDmForm({ ruleId, initial, title, username, avatarUrl, tiktok }: AutoDmFormProps) {
  const t = useTranslations('inbox.builderAutoDmForm')
  const tf = useTranslations('inbox.autoDmFlow')
  const FAILED = t('couldnTReachTheServerTryAgain')
  const placeholders = usePlaceholders()
  const router = useRouter()
  const starter = useTranslations('inbox.autoDmFlow.starter')
  const isOldFollowRule = ruleId !== null && initial.followGate && !initial.notFollowText
  const [start] = useState<AutoDmRuleInput>(() =>
    ruleId
      ? { ...initial, notFollowText: initial.notFollowText || DEFAULT_NOT_FOLLOW_TEXT }
      : {
          ...initial,
          publicReplies: [starter('publicReply')],
          openerText: starter('openerText'),
          openerButton: starter('openerButton'),
          followText: starter('followText'),
          followButton: starter('followButton'),
          notFollowText: starter('notFollowText'),
        },
  )
  const [rule, setRule] = useState(start)
  const [posts, setPosts] = useState<RulePost[] | null>(null)
  const [postsError, setPostsError] = useState<string | null>(null)
  const [openStep, setOpenStep] = useState<StepId | null>(ruleId ? null : 'trigger')
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // `rule` keeps what was typed for Instagram, so picking TikTok and back loses nothing.
  const shown = forPlatform(rule)
  const isTikTok = rule.platform === 'tiktok'
  const [preview, dispatch] = usePreview(shown)
  const discardDialog = useRef<HTMLDialogElement>(null)
  const tryDialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    listRulePostsAction().then(
      (result) => ('error' in result ? setPostsError(result.error) : setPosts(result.posts)),
      () => setPostsError(t('couldnTLoadPostsReloadThePage')),
    )
  }, [t])

  // Next keeps the form alive after Simpan leads back to the list: opened again, it must not still be saving.
  useLayoutEffect(() => () => setSaving(false), [])

  const set: SetField = (key, value) => setRule((current) => ({ ...current, [key]: value }))
  const problems = flowProblems(shown)
  const isDirty = JSON.stringify(rule) !== JSON.stringify(start)
  const previewPost = isTikTok ? null : rule.scope === 'one' ? (posts?.find((post) => post.id === rule.mediaId) ?? null) : (posts?.[0] ?? null)
  const missing =
    showErrors && problems.length > 0
      ? tf('missing', { count: problems.length, steps: [...new Set(problems.map((problem) => tf(`steps.${problem.step}`)))].join(', ') })
      : null

  /** The phone shows the step that is being edited. */
  function openTo(step: StepId | null) {
    setOpenStep(step)
    if (step) dispatch({ type: 'show', step, rule: shown })
  }

  function pickPlatform(platform: DmPlatform) {
    if (platform === rule.platform) return
    setRule({ ...rule, platform, dmTrigger: platform === 'tiktok' || start.dmTrigger })
    setOpenStep('trigger')
    dispatch({ type: 'reset', source: 'comment' })
  }

  async function save() {
    const first = problems[0]
    if (first) {
      setShowErrors(true)
      openTo(first.step)
      requestAnimationFrame(() => document.getElementById(`langkah-${first.step}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }))
      return
    }
    setSaving(true)
    setError(null)
    const name = rule.name.trim() || (rule.matchAny ? tf('autoNameAny') : tf('autoName', { keyword: rule.keywords[0] ?? '' })).slice(0, NAME_MAX_LENGTH)
    const failure = await saveAutoDmRuleAction(ruleId, normalizeRule({ ...rule, name })).catch(() => FAILED)
    if (failure) {
      setError(failure)
      setSaving(false)
      return
    }
    router.push(BACK)
  }

  function cancel() {
    if (isDirty) discardDialog.current?.showModal()
    else router.push(BACK)
  }

  const saveButton = (
    <button type="button" onClick={save} disabled={saving} className={PILL_DARK}>
      {saving ? t('saving') : ruleId ? t('save') : tf('saveActive')}
    </button>
  )
  const account = isTikTok ? { username: tiktok?.name ?? username, avatarUrl: null } : { username, avatarUrl }
  const phone = <PhonePreview rule={shown} {...account} post={previewPost} state={preview} dispatch={dispatch} />

  return (
    <div>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_290px]">
        <div className="max-w-2xl space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[11px] font-semibold tracking-[0.06em] text-zinc-500 uppercase">Auto DM</p>
              <h1 className="text-2xl font-semibold tracking-tight break-words text-zinc-900">{title}</h1>
              <p className="max-w-prose text-sm text-pretty text-zinc-600">{tf(ruleId ? 'introEdit' : isTikTok ? 'introTikTok' : 'intro')}</p>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={cancel} className={PILL_QUIET}>
                {t('cancel')}
              </button>
              <span className="hidden lg:contents">{saveButton}</span>
            </div>
          </header>

          <div className="max-lg:hidden empty:hidden">{(error ?? missing) && <Notice tone="error">{error ?? missing}</Notice>}</div>

          {(isTikTok || (tiktok && !ruleId)) && (
            <div className="space-y-3">
              {ruleId ? (
                <p className="flex items-center gap-1.5 text-sm font-medium text-zinc-900">
                  <DmPlatformIcon platform={rule.platform} />
                  {DM_PLATFORM_NAMES[rule.platform]}
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <span className="text-sm font-medium text-zinc-900">{t('platform')}</span>
                  <Segmented label={t('platform')} options={PLATFORMS} value={rule.platform} onChange={pickPlatform} />
                </div>
              )}
              {isTikTok && !tiktok?.connected && (
                <Notice tone="warning">
                  {t.rich('tiktokNotConnected', {
                    settings: (chunks) => (
                      <Link href="/pengaturan#tiktok-dm" className="font-medium underline">
                        {chunks}
                      </Link>
                    ),
                  })}
                </Notice>
              )}
            </div>
          )}

          <FlowSteps
            rule={shown}
            set={set}
            username={username}
            posts={posts}
            postsError={postsError}
            openStep={openStep}
            onOpenStep={openTo}
            playing={preview.at !== openStep ? preview.at : null}
            showErrors={showErrors}
            isOldFollowRule={isOldFollowRule}
          />
          <label className="block space-y-1 border-t border-zinc-200 pt-6">
            <span className="text-sm font-medium text-zinc-900">{t('automationName')}</span>
            <input value={rule.name} onChange={(event) => set('name', event.target.value)} maxLength={NAME_MAX_LENGTH} placeholder={placeholders.name} className={FIELD} />
            <span className="block text-xs text-zinc-600">{tf('nameHint')}</span>
          </label>
          <div className="max-lg:hidden">{saveButton}</div>
        </div>
        <aside aria-label={tf('preview.title')} className="hidden h-[calc(100dvh-9rem)] min-h-[30rem] self-start lg:sticky lg:top-0 lg:block">
          {phone}
        </aside>
      </div>

      <div className="sticky -bottom-6 z-20 -mx-4 mt-6 -mb-6 space-y-2 border-t border-zinc-200 bg-white px-4 py-3 md:-mx-8 md:-bottom-8 md:-mb-8 md:px-8 lg:hidden">
        {(error ?? missing) && (
          <p role="alert" className="text-sm text-red-700">
            {error ?? missing}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => tryDialog.current?.showModal()} className={`${PILL_QUIET} gap-1.5`}>
            <Play size={15} aria-hidden="true" />
            {tf('preview.open')}
          </button>
          {saveButton}
        </div>
      </div>

      <dialog ref={tryDialog} aria-label={tf('preview.title')} className="m-0 h-dvh max-h-none w-full max-w-none flex-col gap-2 overflow-y-auto bg-white p-4 open:flex lg:hidden">
        <button type="button" onClick={() => tryDialog.current?.close()} className={`${PILL_QUIET} shrink-0 gap-1.5 self-end`}>
          <X size={15} aria-hidden="true" />
          {tf('preview.close')}
        </button>
        <div className="min-h-[30rem] flex-1">{phone}</div>
      </dialog>

      <dialog
        ref={discardDialog}
        aria-labelledby="buang-judul"
        className="m-auto w-[min(26rem,calc(100%-2rem))] rounded-xl border border-zinc-200 p-5 shadow-xl backdrop:bg-black/30"
      >
        <h2 id="buang-judul" className="font-semibold text-zinc-900">
          {t('discardChanges')}
        </h2>
        <p className="mt-1 text-sm text-zinc-500">{t('yourUnsavedChangesWillBeLost')}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => discardDialog.current?.close()} className={PILL_QUIET}>
            {t('keepEditing')}
          </button>
          <button type="button" onClick={() => router.push(BACK)} className={`${PILL} bg-red-600 text-white hover:bg-red-700`}>
            {t('discard')}
          </button>
        </div>
      </dialog>
    </div>
  )
}
