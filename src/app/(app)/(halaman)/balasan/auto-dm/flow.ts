import {
  keywordRule,
  nextDm,
  tappedRule,
  TEMPLATE_TEXT_MAX_LENGTH,
  TEXT_MAX_LENGTH,
  type AnswerKind,
  type AutoDmRule,
  type AutoDmRuleInput,
  type RunStep,
} from '@/lib/auto-dm-rules'
import type { DmPlatform } from '@/lib/inbox-rules'

/** The steps of a rule, in the order a person goes through them. */
export const STEPS = ['trigger', 'reply', 'opener', 'follow', 'main'] as const
export type StepId = (typeof STEPS)[number]

/** TikTok has no public reply, buttons or follow check, so its rules skip the steps in between. */
export const STEPS_BY_PLATFORM: Record<DmPlatform, readonly StepId[]> = { instagram: STEPS, tiktok: ['trigger', 'main'] }

export const isStepOn = (rule: AutoDmRuleInput, step: StepId) =>
  step === 'reply' ? rule.publicReply : step === 'opener' ? rule.opener : step === 'follow' ? rule.followGate : true

/** The field a problem belongs to; each step shows its own. */
export type ProblemField =
  | 'mediaId'
  | 'keywords'
  | 'publicReplies'
  | 'openerText'
  | 'openerButton'
  | 'followText'
  | 'followButton'
  | 'mainText'
  | 'linkText'
  | 'linkUrl'

export interface Problem {
  step: StepId
  field: ProblemField
  /** A key of the `validation` messages. */
  message: string
}

const isHttpsUrl = (value: string) => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname.includes('.')
  } catch {
    return false
  }
}

/** Everything still missing, step by step. Lengths are held by the fields' maxLength. */
export function flowProblems(rule: AutoDmRuleInput): Problem[] {
  const checks: [boolean, StepId, ProblemField, string][] = [
    [rule.scope === 'one' && !rule.mediaId, 'trigger', 'mediaId', 'postRequired'],
    [!rule.matchAny && !rule.keywords.some((keyword) => keyword.trim()), 'trigger', 'keywords', 'keywordRequired'],
    [rule.publicReply && !rule.publicReplies.some((reply) => reply.trim()), 'reply', 'publicReplies', 'replyRequired'],
    [rule.opener && !rule.openerText.trim(), 'opener', 'openerText', 'openerRequired'],
    [rule.opener && !rule.openerButton.trim(), 'opener', 'openerButton', 'openerButtonRequired'],
    [rule.followGate && !rule.followText.trim(), 'follow', 'followText', 'followRequired'],
    [rule.followGate && !rule.followButton.trim(), 'follow', 'followButton', 'followButtonRequired'],
    [!rule.mainText.trim(), 'main', 'mainText', 'mainRequired'],
    [rule.mainText.length > (rule.linkButton ? TEMPLATE_TEXT_MAX_LENGTH : TEXT_MAX_LENGTH), 'main', 'mainText', rule.linkButton ? 'templateLimit' : 'textLimit'],
    [rule.linkButton && !rule.linkText.trim(), 'main', 'linkText', 'linkButtonRequired'],
    [rule.linkButton && !isHttpsUrl(rule.linkUrl.trim()), 'main', 'linkUrl', 'urlInvalid'],
  ]
  return checks.filter(([fails]) => fails).map(([, step, field, message]) => ({ step, field, message }))
}

/* ---- The phone preview. auto-dm-rules.ts decides every answer, as it does for the runner; nothing is sent. ---- */

export type Part = 'opener' | 'follow' | 'notFollowed' | 'unreadable' | 'main'

export type Entry =
  | { id: number; from: 'account'; part: Part }
  | { id: number; from: 'person'; tap: 'opener' | 'follow' }
  | { id: number; from: 'person'; text: string }

export type PreviewNote =
  | 'idleComment'
  | 'idleDm'
  | 'notified'
  | 'opener'
  | 'follow'
  | 'followUnchecked'
  | 'notFollowed'
  | 'unreadable'
  | 'main'
  | 'mainAgain'
  | 'profile'
  | 'followed'
  | 'ignored'
  | 'link'

export interface PreviewState {
  source: 'comment' | 'dm'
  view: 'comments' | 'dm' | 'profile'
  follows: boolean
  /** Where the run stands, as the engine stores it; 'started' until the first DM. */
  step: RunStep
  commented: boolean
  entries: Entry[]
  /** The account is "typing": taps made meanwhile get the one reply that is coming. */
  pending: AnswerKind | null
  note: PreviewNote
  /** The step the phone is showing, once someone plays; null before that. */
  at: StepId | null
}

export type PreviewAction =
  | { type: 'reset'; source?: PreviewState['source'] }
  | { type: 'setFollows'; follows: boolean }
  | { type: 'comment' }
  | { type: 'openDm' }
  | { type: 'tap'; button: 'opener' | 'follow' }
  | { type: 'send'; text: string; rule: AutoDmRuleInput }
  | { type: 'answer'; rule: AutoDmRuleInput }
  | { type: 'openProfile' }
  | { type: 'closeProfile' }
  | { type: 'link' }
  | { type: 'show'; step: StepId; rule: AutoDmRuleInput }

export const startPreview = (source: PreviewState['source'], follows: boolean): PreviewState => ({
  source,
  view: source === 'comment' ? 'comments' : 'dm',
  follows,
  step: 'started',
  commented: false,
  entries: [],
  pending: null,
  note: source === 'comment' ? 'idleComment' : 'idleDm',
  at: null,
})

const STEP_OF: Record<Part, StepId> = { opener: 'opener', follow: 'follow', notFollowed: 'follow', unreadable: 'follow', main: 'main' }

type NewEntry = { from: 'account'; part: Part } | { from: 'person'; tap: 'opener' | 'follow' } | { from: 'person'; text: string }

const add = (entries: Entry[], entry: NewEntry): Entry[] => [...entries, { ...entry, id: entries.length } as Entry]

const MARKS = { openerText: 'opener', followText: 'follow', notFollowText: 'notFollowed', mainText: 'main' } as const
const isMark = (text: string): text is Part => Object.values<string>(MARKS).includes(text)

const asStored = (rule: AutoDmRuleInput): AutoDmRule => ({ ...rule, id: 'coba', isActive: true, createdAt: new Date() })

/** The engine's next DM. It gets a rule whose texts are part names, so the answer says which part it is. */
function nextAnswer(state: PreviewState, rule: AutoDmRuleInput) {
  const isFirstToComment = state.source === 'comment' && state.step === 'started'
  // Instagram tells the follow status only once the person has written or tapped.
  const follows = isFirstToComment ? null : state.follows
  const { step, message } = nextDm({ ...asStored(rule), ...MARKS }, '', { kind: state.pending ?? 'keyword', step: state.step, follows })
  const part = isMark(message.text) ? message.text : 'unreadable'
  const note: PreviewNote =
    state.step === 'main_sent' ? 'mainAgain' : part === 'follow' && isFirstToComment ? 'followUnchecked' : part
  return { step, part, note }
}

/** Whether a typed message is a tap ("sudah"), a keyword, or neither. */
function kindOfText(state: PreviewState, input: AutoDmRuleInput, text: string): AnswerKind | null {
  const rule = { ...asStored(input), mediaId: null }
  const now = new Date()
  const runs = new Map(
    state.step === 'started' ? [] : [[rule.id, { step: state.step, buttons: [], createdAt: now, updatedAt: now }]],
  )
  if (tappedRule([rule], runs, text, now)) return 'tap'
  return keywordRule([rule], runs, text, now) ? 'keyword' : null
}

export function previewReducer(state: PreviewState, action: PreviewAction): PreviewState {
  switch (action.type) {
    case 'reset':
      return startPreview(action.source ?? state.source, state.follows)
    case 'setFollows':
      return { ...state, follows: action.follows }
    case 'comment':
      return { ...state, commented: true, pending: 'keyword', at: 'trigger' }
    case 'openDm':
      return { ...state, view: 'dm', note: noteOfLast(state) }
    case 'tap':
      if (state.pending) return state
      return { ...state, entries: add(state.entries, { from: 'person', tap: action.button }), pending: 'tap' }
    case 'send': {
      const text = action.text.trim()
      if (!text) return state
      const sent = { ...state, entries: add(state.entries, { from: 'person', text }) }
      if (state.pending) return sent
      const kind = kindOfText(state, action.rule, text)
      if (!kind) return { ...sent, note: 'ignored' }
      return { ...sent, pending: kind, at: state.step === 'started' ? 'trigger' : state.at }
    }
    case 'answer': {
      if (!state.pending) return state
      const { step, part, note } = nextAnswer(state, action.rule)
      const answered = { ...state, entries: add(state.entries, { from: 'account', part }), pending: null, step, at: STEP_OF[part] }
      return state.view === 'comments'
        ? { ...answered, note: 'notified', at: action.rule.publicReply ? 'reply' : 'trigger' }
        : { ...answered, note }
    }
    case 'openProfile':
      return { ...state, view: 'profile', note: state.follows ? 'followed' : 'profile' }
    case 'closeProfile':
      return { ...state, view: 'dm', note: state.follows ? 'followed' : noteOfLast(state) }
    case 'link':
      return { ...state, note: 'link' }
    case 'show':
      return showStep(state, action.step, action.rule)
  }
}

function noteOfLast(state: PreviewState): PreviewNote {
  const last = state.entries.findLast((entry) => entry.from === 'account')
  if (last?.part === 'follow' && state.source === 'comment' && state.entries.length === 1) return 'followUnchecked'
  return last ? last.part : state.note
}

/** The phone as it looks at a step: what the owner sees while editing it. */
function showStep(state: PreviewState, step: StepId, rule: AutoDmRuleInput): PreviewState {
  const start = startPreview('comment', state.follows)
  if (step === 'trigger') return start
  if (step === 'reply') return { ...start, commented: true, at: 'reply', note: 'notified', entries: firstEntries(rule), step: rule.opener ? 'opener_sent' : rule.followGate ? 'follow_requested' : 'main_sent' }

  let entries: Entry[] = []
  if (rule.opener) {
    entries = add(entries, { from: 'account', part: 'opener' })
    if (step === 'opener') return { ...start, view: 'dm', commented: true, step: 'opener_sent', entries, note: 'opener', at: 'opener' }
    entries = add(entries, { from: 'person', tap: 'opener' })
  }
  if (step === 'follow') {
    entries = add(entries, { from: 'account', part: 'follow' })
    entries = add(entries, { from: 'person', tap: 'follow' })
    entries = add(entries, { from: 'account', part: 'notFollowed' })
    return { ...start, follows: false, view: 'dm', commented: true, step: 'follow_requested', entries, note: 'notFollowed', at: 'follow' }
  }
  if (rule.followGate && !rule.opener) {
    entries = add(entries, { from: 'account', part: 'follow' })
    entries = add(entries, { from: 'person', tap: 'follow' })
  }
  entries = add(entries, { from: 'account', part: 'main' })
  return { ...start, follows: rule.followGate ? true : state.follows, view: 'dm', commented: true, step: 'main_sent', entries, note: 'main', at: 'main' }
}

const firstEntries = (rule: AutoDmRuleInput): Entry[] =>
  add([], { from: 'account', part: rule.opener ? 'opener' : rule.followGate ? 'follow' : 'main' })
