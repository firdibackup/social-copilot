'use client'

import { useTranslations } from 'next-intl'
import { BatteryFull, ChevronLeft, Heart, RotateCcw, Send, Signal, Wifi } from 'lucide-react'
import { useEffect, useReducer, useRef, useState, type Dispatch, type ReactNode } from 'react'
import { DM_PLATFORM_NAMES } from '@/components/dm-platform-icon'
import { ExternalImage } from '@/components/media-image'
import { DEFAULT_NOT_FOLLOW_TEXT, FOLLOW_UNREADABLE_TEXT, PROFILE_BUTTON, type AutoDmRuleInput } from '@/lib/auto-dm-rules'
import type { RulePost } from '../auto-dm-actions'
import { Segmented, usePlaceholders, withoutExample } from './fields'
import { previewReducer, startPreview, type Entry, type Part, type PreviewAction, type PreviewState } from './flow'

/** What a commenter writes in "kata apa pun" mode. */
const ANY_COMMENT = 'Keren banget! 🤩'
const TYPING_MS = 700

/** The preview's state, kept by the form so it survives moving between the desktop column and the phone sheet. */
export function usePreview(rule: AutoDmRuleInput) {
  const [state, dispatch] = useReducer(previewReducer, startPreview('comment', false))
  const latest = useRef(rule)
  useEffect(() => {
    latest.current = rule
  })
  useEffect(() => {
    if (!state.pending) return
    const timer = setTimeout(() => dispatch({ type: 'answer', rule: latest.current }), TYPING_MS)
    return () => clearTimeout(timer)
  }, [state.pending])
  const isDmGone = state.source === 'dm' && !rule.dmTrigger
  useEffect(() => {
    if (isDmGone) dispatch({ type: 'reset', source: 'comment' })
  }, [isDmGone])
  return [state, dispatch] as const
}

interface PhonePreviewProps {
  rule: AutoDmRuleInput
  username: string
  avatarUrl: string | null
  /** The chosen post, or the newest one for "Semua post"; null leaves the picture dark. */
  post: RulePost | null
  state: PreviewState
  dispatch: Dispatch<PreviewAction>
}

interface ViewProps extends PhonePreviewProps {
  keyword: string
}

/** A dark phone to try the rule in: comment, tap the buttons, follow or not. Nothing is sent. */
export function PhonePreview(props: PhonePreviewProps) {
  const { rule, state, dispatch } = props
  const t = useTranslations('inbox.autoDmFlow.preview')
  const tf = useTranslations('inbox.autoDmFlow.follow')
  const keyword = rule.matchAny ? ANY_COMMENT : (rule.keywords[0] ?? 'MAU')
  const PEOPLE = [
    { value: 'no', label: tf('no') },
    { value: 'yes', label: tf('yes') },
  ] as const
  const SOURCES = [
    { value: 'comment', label: t('comment') },
    { value: 'dm', label: 'DM' },
  ] as const

  return (
    <div className="mx-auto flex h-full w-[290px] flex-col items-center gap-3">
      <div className="flex w-full items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-zinc-900">{t('title')}</h2>
          <p className="text-xs text-zinc-600">{t('hint')}</p>
        </div>
        <button
          type="button"
          onClick={() => dispatch({ type: 'reset' })}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-800 hover:bg-zinc-50 lg:min-h-9"
        >
          <RotateCcw size={14} aria-hidden="true" />
          {t('restart')}
        </button>
      </div>
      {(rule.followGate || rule.dmTrigger) && (
        <div className="flex w-full flex-col items-start gap-2">
          {rule.followGate && (
            <Segmented label={t('person')} options={PEOPLE} value={state.follows ? 'yes' : 'no'} onChange={(value) => dispatch({ type: 'setFollows', follows: value === 'yes' })} />
          )}
          {rule.dmTrigger && (
            <div className="flex items-center gap-2 text-sm text-zinc-600">
              {t('from')}
              <Segmented label={t('from')} options={SOURCES} value={state.source} onChange={(source) => dispatch({ type: 'reset', source })} />
            </div>
          )}
        </div>
      )}
      <p aria-live="polite" className="flex min-h-10 w-full items-center text-sm text-pretty text-zinc-800">
        {t(`note.${state.note}`, { url: rule.linkUrl })}
      </p>
      <div className="max-h-[37rem] min-h-0 w-full flex-1 rounded-[44px] bg-zinc-950 p-2.5 shadow-xl">
        <div className="relative flex h-full flex-col overflow-hidden rounded-[36px] bg-black text-white">
          <StatusBar />
          {state.view === 'comments' && <CommentsView {...props} keyword={keyword} />}
          {state.view === 'dm' && <DmView {...props} keyword={keyword} />}
          {state.view === 'profile' && <ProfileView {...props} keyword={keyword} />}
        </div>
      </div>
    </div>
  )
}

function StatusBar() {
  return (
    <div className="flex items-center justify-between px-6 pt-3 pb-1 text-[12px] font-semibold" aria-hidden="true">
      <span>11:45</span>
      <span className="flex items-center gap-1">
        <Signal size={13} />
        <Wifi size={13} />
        <BatteryFull size={16} />
      </span>
    </div>
  )
}

function Avatar({ username, avatarUrl, size = 'size-7' }: { username: string; avatarUrl: string | null; size?: string }) {
  if (avatarUrl) return <ExternalImage src={avatarUrl} className={`${size} shrink-0 rounded-full bg-white object-cover`} />
  return (
    <span className={`${size} flex shrink-0 items-center justify-center rounded-full bg-zinc-700 text-[11px] font-semibold text-white`}>
      {username.charAt(0).toUpperCase() || '?'}
    </span>
  )
}

/** The text field at the bottom of the phone; it starts with the keyword so one press sets the flow off. */
function Composer({ initial, onSend, label }: { initial: string; onSend: (text: string) => void; label: string }) {
  const t = useTranslations('inbox.autoDmFlow.preview')
  const [text, setText] = useState(initial)
  return (
    <form
      className="flex items-center gap-1 border-t border-white/10 p-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!text.trim()) return
        onSend(text)
        setText('')
      }}
    >
      <input
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder={t('typeHere')}
        aria-label={label}
        className="h-10 min-w-0 flex-1 rounded-full border-0 bg-[#262626] px-3.5 text-base text-white placeholder:text-zinc-400 focus-visible:outline-2 focus-visible:outline-[#0095F6] md:text-[13px]"
      />
      <button type="submit" disabled={!text.trim()} className="h-10 cursor-pointer rounded-full px-3 text-[13px] font-semibold text-[#4db5ff] disabled:cursor-default disabled:text-zinc-500">
        {t('send')}
      </button>
    </form>
  )
}

function CommentsView({ rule, username, avatarUrl, post, state, dispatch, keyword }: ViewProps) {
  const t = useTranslations('inbox.autoDmFlow.preview')
  const tp = useTranslations('inbox.builderPhonePreview')
  const placeholders = usePlaceholders()
  const reply = rule.publicReplies.find((variation) => variation.trim()) ?? withoutExample(placeholders.variation)
  const answered = state.commented && !state.pending
  return (
    <div className="relative flex-1 overflow-hidden text-[13px]">
      <div className="aspect-square w-full bg-zinc-900 opacity-50">
        {post?.thumbnailUrl && <ExternalImage src={post.thumbnailUrl} className="size-full object-cover" />}
      </div>
      {answered && (
        <button
          type="button"
          onClick={() => dispatch({ type: 'openDm' })}
          className="animate-modal-in absolute inset-x-2 top-1 z-10 flex cursor-pointer items-center gap-2.5 rounded-2xl bg-zinc-100 p-2.5 text-left text-zinc-900 shadow-lg focus-visible:outline-2 focus-visible:outline-[#0095F6]"
        >
          <Avatar username={username} avatarUrl={avatarUrl} size="size-9" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{t('newDm', { username })}</span>
            <span className="block text-zinc-600">{t('tapToOpen')}</span>
          </span>
        </button>
      )}
      <div className="absolute inset-x-0 bottom-0 flex h-[58%] flex-col rounded-t-2xl bg-[#1a1a1a]">
        <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-zinc-600" />
        <p className="relative border-b border-white/10 py-2 text-center font-semibold">
          {tp('comments')} <Send size={16} className="absolute top-2 right-3.5" aria-hidden="true" />
        </p>
        <div className="flex-1 space-y-4 overflow-y-auto p-3">
          {state.commented && (
            <CommentLine avatar={<Avatar username={t('you')} avatarUrl={null} />} name={t('you')} text={keyword} />
          )}
          {answered && rule.publicReply && (
            <div className="animate-fade-in pl-9">
              <CommentLine avatar={<Avatar username={username} avatarUrl={avatarUrl} size="size-6" />} name={username} text={reply} />
            </div>
          )}
          {['w-3/5', 'w-2/5'].map((width) => (
            <div key={width} aria-hidden="true" className="flex items-center gap-2">
              <span className="size-7 rounded-full bg-white/10" />
              <span className="flex-1 space-y-1.5">
                <span className="block h-2 w-1/4 rounded-full bg-white/10" />
                <span className={`block h-2 rounded-full bg-white/10 ${width}`} />
              </span>
            </div>
          ))}
        </div>
        {!state.commented && <Composer key={keyword} initial={keyword} label={tp('addAComment')} onSend={() => dispatch({ type: 'comment' })} />}
      </div>
    </div>
  )
}

function CommentLine({ avatar, name, text }: { avatar: ReactNode; name: string; text: string }) {
  const t = useTranslations('inbox.builderPhonePreview')
  return (
    <div className="flex gap-2">
      {avatar}
      <div className="min-w-0 flex-1">
        <p className="text-[12px]">
          <span className="font-semibold">{name}</span> <span className="text-zinc-400">{t('justNow')}</span>
        </p>
        <p className="break-words whitespace-pre-line">{text}</p>
      </div>
      <Heart size={12} className="mt-1 shrink-0 text-zinc-400" aria-hidden="true" />
    </div>
  )
}

function DmView(props: ViewProps) {
  const { username, avatarUrl, state, dispatch, rule, keyword } = props
  const t = useTranslations('inbox.autoDmFlow.preview')
  const tp = useTranslations('inbox.builderPhonePreview')
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [state.entries.length, state.pending])
  return (
    <div className="flex min-h-0 flex-1 flex-col text-[13px]">
      <div className="flex items-center gap-2.5 border-b border-white/10 px-3 py-2">
        <Avatar username={username} avatarUrl={avatarUrl} />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-semibold">{username}</p>
          <p className="text-[11px] text-zinc-400">{DM_PLATFORM_NAMES[rule.platform]}</p>
        </div>
      </div>
      <div ref={list} tabIndex={0} role="log" aria-label="DM" className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-3 [scrollbar-color:#52525b_transparent] [scrollbar-width:thin] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0095F6]">
        {state.source === 'comment' && <p className="text-center text-[11px] text-zinc-400">{tp('replyingTo', { comment: keyword })}</p>}
        {state.entries.map((entry) => (
          <EntryBubble key={entry.id} entry={entry} {...props} />
        ))}
        {state.pending && (
          <div className="flex items-end gap-2">
            <Avatar username={username} avatarUrl={avatarUrl} size="size-6" />
            <p className="flex gap-1 rounded-2xl bg-[#262626] px-3.5 py-3">
              <span className="sr-only">{t('typing', { username })}</span>
              {[0, 1, 2].map((dot) => (
                <span key={dot} aria-hidden="true" className="typing-dot size-1.5 rounded-full bg-zinc-300" style={{ animationDelay: `${dot * 140}ms` }} />
              ))}
            </p>
          </div>
        )}
      </div>
      <Composer
        key={`${state.source}-${state.entries.length === 0 ? keyword : 'chat'}`}
        initial={state.entries.length === 0 ? keyword : ''}
        label={tp('sendAMessage')}
        onSend={(text) => dispatch({ type: 'send', text, rule })}
      />
    </div>
  )
}

function EntryBubble({ entry, rule, username, avatarUrl, dispatch }: ViewProps & { entry: Entry }) {
  const placeholders = usePlaceholders()
  const withAccount = (text: string) => text.replaceAll('{akun}', username)
  const example = (value: string, placeholder: string) => value.trim() || withoutExample(placeholder)
  const followButton = example(rule.followButton, placeholders.followButton)
  const openerButton = example(rule.openerButton, placeholders.openerButton)

  if (entry.from === 'person') {
    const text = 'text' in entry ? entry.text : entry.tap === 'opener' ? openerButton : followButton
    return <p className="animate-fade-in ml-auto w-fit max-w-[80%] rounded-2xl bg-[#3f56e8] px-3 py-2 break-words">{text}</p>
  }

  const TEXTS: Record<Part, string> = {
    opener: example(rule.openerText, placeholders.openerText),
    follow: withAccount(example(rule.followText, placeholders.followText)),
    notFollowed: withAccount(rule.notFollowText.trim() || DEFAULT_NOT_FOLLOW_TEXT),
    unreadable: FOLLOW_UNREADABLE_TEXT,
    main: example(rule.mainText, placeholders.mainText),
  }
  const followButtons = [
    { title: PROFILE_BUTTON, onClick: () => dispatch({ type: 'openProfile' }) },
    { title: followButton, onClick: () => dispatch({ type: 'tap', button: 'follow' }) },
  ]
  const BUTTONS: Record<Part, { title: string; onClick: () => void }[]> = {
    opener: [{ title: openerButton, onClick: () => dispatch({ type: 'tap', button: 'opener' }) }],
    follow: followButtons,
    notFollowed: followButtons,
    unreadable: followButtons,
    main: rule.linkButton ? [{ title: example(rule.linkText, placeholders.linkText), onClick: () => dispatch({ type: 'link' }) }] : [],
  }
  const isEmptyMain = entry.part === 'main' && !rule.mainText.trim()
  return (
    <div className="animate-fade-in flex items-end gap-2">
      <Avatar username={username} avatarUrl={avatarUrl} size="size-6" />
      <div className="max-w-[82%] overflow-hidden rounded-2xl bg-[#262626]">
        <p className={`px-3 py-2 break-words whitespace-pre-line ${isEmptyMain ? 'text-zinc-400' : ''}`}>{TEXTS[entry.part]}</p>
        {BUTTONS[entry.part].map((button) => (
          <button
            key={button.title}
            type="button"
            onClick={button.onClick}
            className="block min-h-10 w-full cursor-pointer border-t border-white/10 px-3 py-2 text-center font-semibold text-[#4db5ff] hover:bg-white/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0095F6] active:bg-white/10"
          >
            {button.title}
          </button>
        ))}
      </div>
    </div>
  )
}

function ProfileView({ username, avatarUrl, post, state, dispatch }: ViewProps) {
  const t = useTranslations('inbox.autoDmFlow.preview')
  return (
    <div className="flex-1 overflow-hidden text-[13px]">
      <button
        type="button"
        onClick={() => dispatch({ type: 'closeProfile' })}
        className="flex h-11 w-full cursor-pointer items-center gap-1 px-2 font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#0095F6]"
      >
        <ChevronLeft size={20} aria-hidden="true" />
        {t('back')}
      </button>
      <div className="flex flex-col items-center gap-2 px-4 py-3">
        <Avatar username={username} avatarUrl={avatarUrl} size="size-18" />
        <p className="text-[15px] font-semibold">{username}</p>
        <button
          type="button"
          aria-pressed={state.follows}
          onClick={() => {
            dispatch({ type: 'setFollows', follows: !state.follows })
            dispatch({ type: 'openProfile' })
          }}
          className={`mt-1 min-h-10 w-full cursor-pointer rounded-lg font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0095F6] ${state.follows ? 'bg-[#363636] text-white' : 'bg-[#0074cc] text-white'}`}
        >
          {t(state.follows ? 'following' : 'followAction')}
        </button>
      </div>
      <div className="aspect-square bg-zinc-900">
        {post?.thumbnailUrl && <ExternalImage src={post.thumbnailUrl} className="size-full object-cover" />}
      </div>
    </div>
  )
}
