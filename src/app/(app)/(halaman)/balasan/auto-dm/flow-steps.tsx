'use client'

import { useTranslations } from 'next-intl'
import { ArrowRight, RotateCcw } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  BUTTON_MAX_LENGTH,
  EXAMPLE_KEYWORDS,
  FOLLOW_UNREADABLE_TEXT,
  KEYWORD_MAX_LENGTH,
  MAX_KEYWORDS,
  MAX_VARIATIONS,
  PROFILE_BUTTON,
  TEMPLATE_TEXT_MAX_LENGTH,
  TEXT_MAX_LENGTH,
  URL_MAX_LENGTH,
  VARIATION_MAX_LENGTH,
  type AutoDmRuleInput,
} from '@/lib/auto-dm-rules'
import type { RulePost } from '../auto-dm-actions'
import { CountedInput, FIELD, Helper, PostPicker, RadioCard, Segmented, TagInput, Toggle, usePlaceholders, Variations } from './fields'
import { flowProblems, isStepOn, STEPS_BY_PLATFORM, type ProblemField, type StepId } from './flow'
import { FieldError, MessageEditor } from './message-editor'
import { Connector, StepCard } from './step-card'

export type SetField = <K extends keyof AutoDmRuleInput>(key: K, value: AutoDmRuleInput[K]) => void

interface FlowStepsProps {
  rule: AutoDmRuleInput
  set: SetField
  username: string
  posts: RulePost[] | null
  postsError: string | null
  openStep: StepId | null
  onOpenStep: (step: StepId | null) => void
  /** The step the phone preview is playing. */
  playing: StepId | null
  /** Errors show only after a try to save. */
  showErrors: boolean
  /** A stored rule whose owner has not seen the "belum follow" text yet. */
  isOldFollowRule: boolean
}

/** Pemicu → Balasan komentar → DM pembuka → Cek follow → Pesan utama, joined by lines that say when each one comes. */
export function FlowSteps({ rule, set, username, posts, postsError, openStep, onOpenStep, playing, showErrors, isOldFollowRule }: FlowStepsProps) {
  const t = useTranslations('inbox.autoDmFlow')
  const tv = useTranslations('inbox.validation')
  const problems = flowProblems(rule)
  const isTikTok = rule.platform === 'tiktok'
  const steps = STEPS_BY_PLATFORM[rule.platform]
  const limits = { max: rule.linkButton ? TEMPLATE_TEXT_MAX_LENGTH : TEXT_MAX_LENGTH }
  const errorOf = (field: ProblemField) => {
    const problem = showErrors ? problems.find((item) => item.field === field) : undefined
    return problem ? tv(problem.message as 'mainRequired', limits) : null
  }

  function card(step: StepId) {
    const hasProblem = problems.some((problem) => problem.step === step)
    return {
      id: step,
      number: steps.indexOf(step) + 1,
      title: t(`steps.${step}`),
      open: openStep === step,
      onToggleOpen: () => onOpenStep(openStep === step ? null : step),
      playing: playing === step,
      status: hasProblem
        ? { text: t('notFilled'), tone: showErrors ? ('error' as const) : ('missing' as const) }
        : step === 'follow' && isOldFollowRule
          ? { text: t('newText'), tone: 'new' as const }
          : null,
    }
  }

  function switchStep(step: StepId, key: 'publicReply' | 'opener' | 'followGate') {
    return (on: boolean) => {
      set(key, on)
      onOpenStep(on ? step : openStep === step ? null : openStep)
    }
  }

  const next = (step: StepId) => {
    const following = steps.slice(steps.indexOf(step) + 1).find((id) => isStepOn(rule, id))
    return following && <NextButton onClick={() => onOpenStep(following)}>{t('next', { step: t(`steps.${following}`) })}</NextButton>
  }

  return (
    <div>
      <StepCard {...card('trigger')} summary={<TriggerSummary rule={rule} />}>
        <TriggerFields rule={rule} set={set} posts={posts} postsError={postsError} errorOf={errorOf} />
        {next('trigger')}
      </StepCard>

      {isTikTok ? (
        <Connector>{t('link.dm')}</Connector>
      ) : (
        <>
          <Connector>{t('link.reply')}</Connector>
          <StepCard
            {...card('reply')}
            on={rule.publicReply}
            onSwitch={switchStep('reply', 'publicReply')}
            offText={t('reply.off')}
            summary={<ReplySummary rule={rule} />}
          >
            <p className="text-sm text-zinc-600">{t('reply.help')}</p>
            <div className="space-y-1.5">
              <Variations
                values={rule.publicReplies.length > 0 ? rule.publicReplies : ['']}
                onChange={(variations) => set('publicReplies', variations)}
                maxLength={VARIATION_MAX_LENGTH}
                maxCount={MAX_VARIATIONS}
              />
              <FieldError>{errorOf('publicReplies')}</FieldError>
            </div>
            {next('reply')}
          </StepCard>

          <Connector>{t('link.dm')}</Connector>
          <OpenerStep card={card('opener')} onSwitch={switchStep('opener', 'opener')} rule={rule} set={set} errorOf={errorOf} next={next('opener')} />

          <Connector>{t(rule.opener ? 'link.tap' : 'link.direct')}</Connector>
          <FollowStep
            card={card('follow')}
            onSwitch={switchStep('follow', 'followGate')}
            rule={rule}
            set={set}
            username={username}
            errorOf={errorOf}
            isOldFollowRule={isOldFollowRule}
            next={next('follow')}
          />

          <Connector>{t(rule.followGate ? 'link.followed' : rule.opener ? 'link.tap' : 'link.direct')}</Connector>
        </>
      )}
      <StepCard
        {...card('main')}
        summary={rule.mainText.trim() ? <Bubble text={rule.mainText} buttons={rule.linkButton && rule.linkText ? [rule.linkText] : []} /> : t('main.empty')}
      >
        <MainFields rule={rule} set={set} errorOf={errorOf} />
      </StepCard>
    </div>
  )
}

const NextButton = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button
    type="button"
    onClick={onClick}
    className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-800 hover:bg-zinc-50 md:min-h-9"
  >
    {children}
    <ArrowRight size={15} aria-hidden="true" />
  </button>
)

/** A message in a closed step, small but with its real text and buttons. */
function Bubble({ text, buttons }: { text: string; buttons: string[] }) {
  return (
    <div className="mt-1.5 w-fit max-w-full overflow-hidden rounded-xl bg-zinc-100 text-[13px] text-zinc-800">
      {/* The padding sits outside the clamp: inside it, the third line would show through. */}
      <div className="px-3 py-2">
        <p className="line-clamp-2 break-words">{text}</p>
      </div>
      {buttons.length > 0 && (
        <p className="flex flex-col divide-zinc-200 border-t border-zinc-200 max-sm:divide-y sm:flex-row sm:divide-x text-center font-semibold text-accent-deep">
          {buttons.map((title) => (
            <span key={title} className="min-w-0 truncate sm:flex-1 px-3 py-1.5">
              {title}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}

interface FieldsProps {
  rule: AutoDmRuleInput
  set: SetField
  errorOf: (field: ProblemField) => string | null
}

type CardProps = Pick<Parameters<typeof StepCard>[0], 'id' | 'number' | 'title' | 'open' | 'onToggleOpen' | 'playing' | 'status'>

function TriggerSummary({ rule }: { rule: AutoDmRuleInput }) {
  const t = useTranslations('inbox.autoDmFlow.trigger')
  const scope = rule.platform === 'tiktok' ? 'tiktok' : rule.scope
  if (!rule.matchAny && rule.keywords.length === 0) return t(scope === 'tiktok' ? 'tiktokEmpty' : 'empty')
  return (
    <div className="space-y-1">
      <p className="flex flex-wrap items-center gap-1.5">
        {t(rule.matchAny ? `${scope}Any` : scope)}
        {!rule.matchAny &&
          rule.keywords.map((keyword) => (
            <span key={keyword} className="rounded-md bg-zinc-100 px-1.5 py-0.5 font-medium text-zinc-900">
              {keyword}
            </span>
          ))}
      </p>
      {rule.dmTrigger && <p>{t(rule.matchAny ? 'alsoDmAny' : 'alsoDm')}</p>}
    </div>
  )
}

function ReplySummary({ rule }: { rule: AutoDmRuleInput }) {
  const t = useTranslations('inbox.autoDmFlow.reply')
  const replies = rule.publicReplies.filter((reply) => reply.trim())
  return (
    <p>
      {replies[0]} {replies.length > 1 && <span className="text-zinc-500">{t('more', { count: replies.length - 1 })}</span>}
    </p>
  )
}

function TriggerFields({ rule, set, posts, postsError, errorOf }: FieldsProps & { posts: RulePost[] | null; postsError: string | null }) {
  const t = useTranslations('inbox.builderAutoDmForm')
  const placeholders = usePlaceholders()
  const SCOPES = [
    { value: 'all', label: t('allPosts') },
    { value: 'one', label: t('onePost') },
  ] as const
  const isTikTok = rule.platform === 'tiktok'
  return (
    <>
      {isTikTok ? (
        <p className="text-sm text-pretty text-zinc-600">{t('tiktokScope')}</p>
      ) : (
        <div className="space-y-2.5">
          <h3 className="text-sm font-medium text-zinc-900">{t('whenSomeoneCommentsOn')}</h3>
          <Segmented label={t('postScope')} options={SCOPES} value={rule.scope} onChange={(scope) => set('scope', scope)} />
          {rule.scope === 'one' && (
            <PostPicker posts={posts} error={postsError} selectedId={rule.mediaId} onSelect={(id) => set('mediaId', id)} />
          )}
          <FieldError>{errorOf('mediaId')}</FieldError>
        </div>
      )}
      <div className="space-y-2.5">
        <h3 className="text-sm font-medium text-zinc-900">{t(isTikTok ? 'tiktokCommentContains' : 'andTheirCommentContains')}</h3>
        <RadioCard name="pemicu" checked={!rule.matchAny} onSelect={() => set('matchAny', false)} label={t('specificWords')}>
          <TagInput
            values={rule.keywords}
            onChange={(keywords) => set('keywords', keywords)}
            placeholder={placeholders.keyword}
            maxLength={KEYWORD_MAX_LENGTH}
            maxCount={MAX_KEYWORDS}
            examples={EXAMPLE_KEYWORDS}
          />
          <FieldError>{errorOf('keywords')}</FieldError>
          <Toggle checked={rule.wholeWord} onChange={(checked) => set('wholeWord', checked)} label={t('matchWholeWordsLinkWonTMatchLinks')} />
        </RadioCard>
        <RadioCard name="pemicu" checked={rule.matchAny} onSelect={() => set('matchAny', true)} label={t('anyWords')}>
          <Helper>{t(isTikTok ? 'everyTikTokCommentGetsADm' : 'everyCommentOnThatPostGetsAReply')}</Helper>
        </RadioCard>
      </div>
      <Toggle
        checked={rule.dmTrigger}
        onChange={(checked) => set('dmTrigger', checked)}
        label={t('alsoReplyWhenSomeoneDmsTheKeyword')}
        helper={
          <Helper warning={rule.matchAny}>
            {t(rule.matchAny ? 'carefulAnyWordsTheDmTriggerMeansAllIncoming' : 'tryADmMeLinkCtaMatchingDmsGet')}
          </Helper>
        }
      />
    </>
  )
}

function OpenerStep({ card, onSwitch, rule, set, errorOf, next }: FieldsProps & { card: CardProps; onSwitch: (on: boolean) => void; next: ReactNode }) {
  const t = useTranslations('inbox.autoDmFlow.opener')
  const tf = useTranslations('inbox.builderAutoDmForm')
  const placeholders = usePlaceholders()
  return (
    <StepCard
      {...card}
      on={rule.opener}
      onSwitch={onSwitch}
      offText={t(rule.followGate ? 'offFollow' : 'offMain')}
      summary={<Bubble text={rule.openerText} buttons={[rule.openerButton].filter(Boolean)} />}
    >
      <p className="text-sm text-zinc-600">{t('help')}</p>
      <MessageEditor
        label={tf('openingMessage')}
        text={rule.openerText}
        onText={(text) => set('openerText', text)}
        placeholder={placeholders.openerText}
        textError={errorOf('openerText')}
        button={{ value: rule.openerButton, onChange: (text) => set('openerButton', text), placeholder: placeholders.openerButton, error: errorOf('openerButton') }}
      />
      {next}
    </StepCard>
  )
}

type FollowStepProps = FieldsProps & { card: CardProps; onSwitch: (on: boolean) => void; username: string; isOldFollowRule: boolean; next: ReactNode }

function FollowStep({ card, onSwitch, rule, set, username, errorOf, isOldFollowRule, next }: FollowStepProps) {
  const t = useTranslations('inbox.autoDmFlow.follow')
  const placeholders = usePlaceholders()
  const starterText = useTranslations('inbox.autoDmFlow.starter')('notFollowText')
  const buttons = [PROFILE_BUTTON, rule.followButton.trim() || placeholders.followButton]
  return (
    <StepCard
      {...card}
      on={rule.followGate}
      onSwitch={onSwitch}
      offText={t('off')}
      summary={
        <Fork
          yes={t('yesText')}
          no={
            <>
              {t('noText')}
              <Bubble text={rule.followText} buttons={buttons} />
            </>
          }
        />
      }
    >
      <p className="text-sm text-zinc-600">{t('help')}</p>
      {isOldFollowRule && <p className="rounded-lg bg-lavender px-3.5 py-2.5 text-sm text-zinc-900">{t('oldRule')}</p>}
      <Fork
        yes={t('yesText')}
        no={
          <div className="mt-2">
            <MessageEditor
              label={t('request')}
              text={rule.followText}
              onText={(text) => set('followText', text)}
              placeholder={placeholders.followText}
              rows={2}
              textError={errorOf('followText')}
              fixedButtons={[PROFILE_BUTTON]}
              button={{ value: rule.followButton, onChange: (text) => set('followButton', text), placeholder: placeholders.followButton, error: errorOf('followButton') }}
              footer={<p className="text-xs text-zinc-600">{t('profileHint', { username, button: PROFILE_BUTTON })}</p>}
            />
            <div className="-ml-[14px]">
              <Connector>{t('tapped')}</Connector>
            </div>
            <MessageEditor
              label={t('notFollowed')}
              text={rule.notFollowText}
              onText={(text) => set('notFollowText', text)}
              placeholder={starterText}
              rows={3}
              fixedButtons={buttons}
              footer={
                <div className="space-y-1">
                  <p className="text-xs text-zinc-600">{t('notFollowedHint', { username })}</p>
                  {rule.notFollowText !== starterText && (
                    <button
                      type="button"
                      onClick={() => set('notFollowText', starterText)}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-sm font-medium text-accent-deep hover:underline md:min-h-8"
                    >
                      <RotateCcw size={14} aria-hidden="true" />
                      {t('reset')}
                    </button>
                  )}
                </div>
              }
            />
          </div>
        }
      />
      <details className="text-sm text-zinc-600">
        <summary className="min-h-11 cursor-pointer py-2.5 font-medium text-zinc-800 md:min-h-0 md:py-1">{t('unreadableTitle')}</summary>
        <p className="mt-1">{t('unreadableText')}</p>
        <Bubble text={FOLLOW_UNREADABLE_TEXT} buttons={buttons} />
      </details>
      {next}
    </StepCard>
  )
}

/** The two ways out of the follow check, side by side when there is room. */
function Fork({ yes, no }: { yes: ReactNode; no: ReactNode }) {
  const t = useTranslations('inbox.autoDmFlow.follow')
  return (
    <div className="@container mt-1.5">
      <div className="grid gap-2.5 @md:grid-cols-[minmax(0,2fr)_minmax(0,5fr)]">
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-zinc-700">
          <h3 className="mb-1 font-semibold text-mint-ink">{t('yes')}</h3>
          {yes}
        </div>
        <div className="min-w-0 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-sm text-zinc-700">
          <h3 className="mb-1 font-semibold text-amber-800">{t('no')}</h3>
          {no}
        </div>
      </div>
    </div>
  )
}

function MainFields({ rule, set, errorOf }: FieldsProps) {
  const t = useTranslations('inbox.builderAutoDmForm')
  const tm = useTranslations('inbox.autoDmFlow.main')
  const placeholders = usePlaceholders()
  return (
    <>
      <p className="text-sm text-zinc-600">{tm('help')}</p>
      <MessageEditor
        label={t('mainMessage')}
        text={rule.mainText}
        onText={(text) => set('mainText', text)}
        placeholder={placeholders.mainText}
        max={rule.linkButton ? TEMPLATE_TEXT_MAX_LENGTH : TEXT_MAX_LENGTH}
        rows={4}
        textError={errorOf('mainText')}
        fixedButtons={rule.linkButton && rule.linkText.trim() ? [rule.linkText] : []}
        footer={!rule.linkButton && <p className="text-xs text-zinc-600">{t('addAnyLinksDirectlyInTheMessage')}</p>}
      />
      {rule.platform === 'instagram' && (
        <Toggle
          checked={rule.linkButton}
          onChange={(checked) => set('linkButton', checked)}
          label={t('addALinkButtonBelowTheMessage')}
          helper={<Helper>{t('aButtonThatOpensYourLinkABookingPage')}</Helper>}
        >
          <div className="space-y-1.5">
            <CountedInput label={t('buttonText')} value={rule.linkText} onChange={(value) => set('linkText', value)} placeholder={placeholders.linkText} max={BUTTON_MAX_LENGTH} />
            <FieldError>{errorOf('linkText')}</FieldError>
          </div>
          <div className="space-y-1.5">
            <label className="block space-y-1">
              <span className="text-sm font-medium text-zinc-900">{t('destinationUrl')}</span>
              <input
                type="url"
                inputMode="url"
                value={rule.linkUrl}
                onChange={(event) => set('linkUrl', event.target.value)}
                maxLength={URL_MAX_LENGTH}
                placeholder={placeholders.linkUrl}
                aria-invalid={Boolean(errorOf('linkUrl'))}
                className={FIELD}
              />
            </label>
            <FieldError>{errorOf('linkUrl')}</FieldError>
          </div>
        </Toggle>
      )}
    </>
  )
}
