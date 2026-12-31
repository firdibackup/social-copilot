import { createTranslator } from 'use-intl/core'
import type { Locale } from '@/i18n/locale-config'
import idInbox from '../../messages/id/inbox.json'
import enInbox from '../../messages/en/inbox.json'
import type { DmPlatform } from './inbox-rules'

const ruleTranslations = (locale: Locale) => createTranslator({ locale, messages: locale === 'en' ? enInbox : idInbox, namespace: 'validation' })

/** Auto DM rules: their shape, validation, matching and the DMs they send. Pure, so the form and tests share it. */

export const NAME_MAX_LENGTH = 60
export const KEYWORD_MAX_LENGTH = 50
export const MAX_KEYWORDS = 20
export const MAX_VARIATIONS = 10
export const VARIATION_MAX_LENGTH = 300
/** Instagram cuts longer button titles; the form counts down from it. */
export const BUTTON_MAX_LENGTH = 20
/** Meta's limit for a button template's text. */
export const TEMPLATE_TEXT_MAX_LENGTH = 640
/** A plain text DM, as in the inbox (REPLY_MAX_LENGTH). */
export const TEXT_MAX_LENGTH = 1000
export const URL_MAX_LENGTH = 2000
/** One run per rule and person in this many hours, however often they comment. */
export const PERSON_COOLDOWN_HOURS = 24
/** What a tap gets while the person doesn't follow yet, unless the owner wrote their own. {akun} is the username. */
export const DEFAULT_NOT_FOLLOW_TEXT =
  'Kayaknya kamu belum follow @{akun} nih. Follow dulu ya, habis itu tekan tombolnya lagi 😊'
/** Instagram didn't say whether they follow: never claims they don't. */
export const FOLLOW_UNREADABLE_TEXT = 'Sebentar ya, status follow kamu belum kebaca. Coba tekan tombolnya sekali lagi 🙏'
export const PROFILE_BUTTON = 'Buka profil'
export const EXAMPLE_KEYWORDS = ['MAU', 'LINK', 'HARGA'] as const

const PAYLOAD_PREFIX = 'autodm:'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NUMERIC_ID = /^\d+$/
// Letters and digits on either side mean the keyword is only part of a longer word.
const WORD_EDGE = '[\\p{L}\\p{N}]'

/** What the form edits and the server stores. */
export interface AutoDmRuleInput {
  platform: DmPlatform
  name: string
  scope: 'all' | 'one'
  /** The one post (Instagram media id); null for every post. */
  mediaId: string | null
  /** "kata apa pun". `keywords` stay for when the owner switches back. */
  matchAny: boolean
  keywords: string[]
  wholeWord: boolean
  dmTrigger: boolean
  publicReply: boolean
  publicReplies: string[]
  opener: boolean
  openerText: string
  openerButton: string
  followGate: boolean
  followText: string
  followButton: string
  /** The answer to "Sudah follow" of someone who doesn't follow yet. Empty: DEFAULT_NOT_FOLLOW_TEXT. */
  notFollowText: string
  mainText: string
  linkButton: boolean
  linkText: string
  linkUrl: string
}

export interface AutoDmRule extends AutoDmRuleInput {
  id: string
  isActive: boolean
  createdAt: Date
}

export const EMPTY_RULE: AutoDmRuleInput = {
  platform: 'instagram',
  name: '',
  scope: 'all',
  mediaId: null,
  matchAny: false,
  keywords: [],
  wholeWord: true,
  dmTrigger: false,
  publicReply: false,
  publicReplies: [''],
  opener: true,
  openerText: '',
  openerButton: '',
  followGate: false,
  followText: '',
  followButton: '',
  notFollowText: '',
  mainText: '',
  linkButton: false,
  linkText: '',
  linkUrl: '',
}

/** The form's copy of a stored rule, with an empty variation to type into when it has none. */
export function toRuleInput(rule: AutoDmRule): AutoDmRuleInput {
  const keys = Object.keys(EMPTY_RULE) as (keyof AutoDmRuleInput)[]
  const input = Object.fromEntries(keys.map((key) => [key, rule[key]])) as unknown as AutoDmRuleInput
  return { ...input, publicReplies: input.publicReplies.length > 0 ? input.publicReplies : [''] }
}

export type RunStep = 'started' | 'opener_sent' | 'follow_requested' | 'main_sent' | 'failed'

export const RUN_STEP_LABELS: Record<RunStep, string> = {
  started: 'Sedang diproses',
  opener_sent: 'DM pembuka terkirim',
  follow_requested: 'Diminta follow dulu',
  main_sent: 'Pesan utama terkirim',
  failed: 'Gagal',
}

export type DmButton =
  | { type: 'postback'; title: string; payload: string }
  | { type: 'web_url'; title: string; url: string }

/** A DM: text alone, or a button template when it has buttons. */
export interface OutgoingDm {
  text: string
  buttons: DmButton[]
}

export interface PlannedDm {
  step: Exclude<RunStep, 'started' | 'failed'>
  message: OutgoingDm
}

export interface CommentTrigger {
  /** The post commented on; null when Instagram doesn't say. */
  mediaId: string | null
  text: string
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** One keyword is enough; capitals don't matter. Whole word by default: "link" doesn't hit "linknya". */
export function matchesText(rule: Pick<AutoDmRuleInput, 'matchAny' | 'keywords' | 'wholeWord'>, text: string): boolean {
  if (rule.matchAny) return true
  return rule.keywords.some((keyword) => {
    const literal = escapeRegExp(keyword)
    const pattern = rule.wholeWord ? `(?<!${WORD_EDGE})${literal}(?!${WORD_EDGE})` : literal
    return new RegExp(pattern, 'iu').test(text)
  })
}

/** Rank of a rule when several match: its post's rule before every post's, keywords before any comment. */
const rank = (rule: AutoDmRule) => (rule.mediaId === null ? 2 : 0) + (rule.matchAny ? 1 : 0)

const byRank = (a: AutoDmRule, b: AutoDmRule) => rank(a) - rank(b) || a.createdAt.getTime() - b.createdAt.getTime()

/** The one rule a comment sets off, or null. Expects the account's active rules. */
export function pickRule<T extends AutoDmRule>(rules: readonly T[], trigger: CommentTrigger): T | null {
  const candidates = rules.filter(
    (rule) => (rule.mediaId === null || rule.mediaId === trigger.mediaId) && matchesText(rule, trigger.text),
  )
  return candidates.toSorted(byRank)[0] ?? null
}

const isHttpsUrl = (value: string) => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.hostname.includes('.')
  } catch {
    return false
  }
}

function buttonProblem(enabled: boolean, title: string, missing: string, locale: Locale): string | null {
  const t = ruleTranslations(locale)
  if (enabled && !title.trim()) return missing
  return title.length > BUTTON_MAX_LENGTH ? t('buttonLimit', { max: BUTTON_MAX_LENGTH }) : null
}

function textProblem(enabled: boolean, text: string, missing: string, max: number, locale: Locale): string | null {
  const t = ruleTranslations(locale)
  if (enabled && !text.trim()) return missing
  if (text.length <= max) return null
  return max === TEMPLATE_TEXT_MAX_LENGTH
    ? t('templateLimit', { max: max })
    : t('textLimit', { max: max })
}

function triggerProblem(rule: AutoDmRuleInput, locale: Locale): string | null {
  const t = ruleTranslations(locale)
  if (!rule.name.trim()) return t('nameRequired')
  if (rule.name.length > NAME_MAX_LENGTH) return t('nameLimit', { max: NAME_MAX_LENGTH })
  if (rule.scope === 'one' && !(rule.mediaId && NUMERIC_ID.test(rule.mediaId))) return t('postRequired')
  if (!rule.matchAny && !rule.keywords.some((keyword) => keyword.trim())) return t('keywordRequired')
  if (rule.keywords.length > MAX_KEYWORDS) return t('keywordCount', { max: MAX_KEYWORDS })
  if (rule.keywords.some((keyword) => keyword.length > KEYWORD_MAX_LENGTH)) {
    return t('keywordLimit', { max: KEYWORD_MAX_LENGTH })
  }
  if (rule.publicReply && !rule.publicReplies.some((reply) => reply.trim())) return t('replyRequired')
  if (rule.publicReplies.length > MAX_VARIATIONS) return t('replyCount', { max: MAX_VARIATIONS })
  if (rule.publicReplies.some((reply) => reply.length > VARIATION_MAX_LENGTH)) {
    return t('replyLimit', { max: VARIATION_MAX_LENGTH })
  }
  return null
}

function messageProblem(rule: AutoDmRuleInput, locale: Locale): string | null {
  const t = ruleTranslations(locale)
  const mainMax = rule.linkButton ? TEMPLATE_TEXT_MAX_LENGTH : TEXT_MAX_LENGTH
  return (
    textProblem(rule.opener, rule.openerText, t('openerRequired'), TEMPLATE_TEXT_MAX_LENGTH, locale) ??
    buttonProblem(rule.opener, rule.openerButton, t('openerButtonRequired'), locale) ??
    textProblem(rule.followGate, rule.followText, t('followRequired'), TEMPLATE_TEXT_MAX_LENGTH, locale) ??
    buttonProblem(rule.followGate, rule.followButton, t('followButtonRequired'), locale) ??
    textProblem(false, rule.notFollowText, '', TEMPLATE_TEXT_MAX_LENGTH, locale) ??
    textProblem(true, rule.mainText, t('mainRequired'), mainMax, locale) ??
    buttonProblem(rule.linkButton, rule.linkText, t('linkButtonRequired'), locale) ??
    (rule.linkUrl.length > URL_MAX_LENGTH || (rule.linkButton && !isHttpsUrl(rule.linkUrl.trim()))
      ? t('urlInvalid')
      : null)
  )
}

/** What still keeps the rule from being saved, or null. Required fields count only in enabled sections. */
export function ruleProblem(rule: AutoDmRuleInput, locale: Locale = 'id'): string | null {
  return triggerProblem(rule, locale) ?? messageProblem(rule, locale)
}

/**
 * The rule with what its platform can't do switched off. TikTok sends no buttons, takes no public reply from here and
 * doesn't say which post a comment is on, so a rule there is a trigger and one message.
 */
export const forPlatform = (rule: AutoDmRuleInput): AutoDmRuleInput =>
  rule.platform === 'instagram'
    ? rule
    : { ...rule, scope: 'all', mediaId: null, publicReply: false, opener: false, followGate: false, linkButton: false }

/** Trimmed, keywords deduped ignoring capitals, empty variations dropped, a post only for "Satu post". */
export function normalizeRule(input: AutoDmRuleInput): AutoDmRuleInput {
  const rule = forPlatform(input)
  const seen = new Set<string>()
  const keywords = rule.keywords
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword !== '' && !seen.has(keyword.toLowerCase()) && seen.add(keyword.toLowerCase()))
  const mediaId = rule.scope === 'one' && rule.mediaId && NUMERIC_ID.test(rule.mediaId) ? rule.mediaId : null
  return {
    ...rule,
    name: rule.name.trim(),
    mediaId,
    keywords,
    publicReplies: rule.publicReplies.map((reply) => reply.trim()).filter(Boolean),
    openerText: rule.openerText.trim(),
    openerButton: rule.openerButton.trim(),
    followText: rule.followText.trim(),
    followButton: rule.followButton.trim(),
    notFollowText: rule.notFollowText.trim(),
    mainText: rule.mainText.trim(),
    linkText: rule.linkText.trim(),
    linkUrl: rule.linkUrl.trim(),
  }
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

const STRING_FIELDS = [
  'name',
  'openerText',
  'openerButton',
  'followText',
  'followButton',
  'notFollowText',
  'mainText',
  'linkText',
  'linkUrl',
] as const
const BOOLEAN_FIELDS = ['matchAny', 'wholeWord', 'dmTrigger', 'publicReply', 'opener', 'followGate', 'linkButton'] as const

/** The rule the browser sent, checked field by field, normalized and validated. */
export function parseRuleInput(input: unknown, locale: Locale = 'id'): { rule: AutoDmRuleInput } | { error: string } {
  const t = ruleTranslations(locale)
  if (!isObject(input)) return { error: t('unreadable') }
  // A form opened before these fields existed doesn't send them.
  const value: Json = { notFollowText: '', platform: 'instagram', ...input }
  const { platform, scope, mediaId, keywords, publicReplies } = value
  const isShaped =
    STRING_FIELDS.every((field) => typeof value[field] === 'string') &&
    BOOLEAN_FIELDS.every((field) => typeof value[field] === 'boolean') &&
    (platform === 'instagram' || platform === 'tiktok') &&
    (scope === 'all' || scope === 'one') &&
    (mediaId === null || typeof mediaId === 'string') &&
    isStringArray(keywords) &&
    isStringArray(publicReplies)
  if (!isShaped) return { error: t('unreadable') }

  const rule = normalizeRule(value as unknown as AutoDmRuleInput)
  const problem = ruleProblem(rule, locale)
  return problem ? { error: problem } : { rule }
}

export const postbackPayload = (ruleId: string) => `${PAYLOAD_PREFIX}${ruleId}`

/** The rule an Auto DM button belongs to; null for any other payload. */
export function ruleIdFromPayload(payload: string): string | null {
  if (!payload.startsWith(PAYLOAD_PREFIX)) return null
  const id = payload.slice(PAYLOAD_PREFIX.length)
  return UUID.test(id) ? id : null
}

const postback = (rule: AutoDmRule, title: string): DmButton => ({
  type: 'postback',
  title,
  payload: postbackPayload(rule.id),
})

export function mainDm(rule: AutoDmRule): PlannedDm {
  const buttons: DmButton[] = rule.linkButton ? [{ type: 'web_url', title: rule.linkText, url: rule.linkUrl }] : []
  return { step: 'main_sent', message: { text: rule.mainText, buttons } }
}

/** A DM that waits for the follow: the profile to follow, and the button to check again. */
const followDm = (rule: AutoDmRule, username: string, text: string): PlannedDm => ({
  step: 'follow_requested',
  message: {
    text: text.replaceAll('{akun}', username).slice(0, TEMPLATE_TEXT_MAX_LENGTH),
    buttons: [
      { type: 'web_url', title: PROFILE_BUTTON, url: `https://www.instagram.com/${username}/` },
      postback(rule, rule.followButton),
    ],
  },
})

/** What a rule answers: a comment or DM with its keyword, or a tap (also typed, e.g. "sudah") on one of its buttons. */
export type AnswerKind = 'keyword' | 'tap'

const sendsOpener = (rule: AutoDmRule, kind: AnswerKind, step: RunStep) =>
  kind === 'keyword' && rule.opener && step !== 'follow_requested' && step !== 'main_sent'

/** Whether the next DM depends on the person following the account. Not once they got the main message. */
export const needsFollowCheck = (rule: AutoDmRule, kind: AnswerKind, step: RunStep): boolean =>
  rule.followGate && step !== 'main_sent' && !sendsOpener(rule, kind, step)

/**
 * The next DM of a person whose run stands at `step` ('started' for a new one). Every combination has one, so a
 * keyword or tap is never left without an answer. `follows` is null when it wasn't checked or Instagram didn't say.
 */
export function nextDm(
  rule: AutoDmRule,
  username: string,
  { kind, step, follows }: { kind: AnswerKind; step: RunStep; follows: boolean | null },
): PlannedDm {
  if (sendsOpener(rule, kind, step)) {
    return { step: 'opener_sent', message: { text: rule.openerText, buttons: [postback(rule, rule.openerButton)] } }
  }
  if (!needsFollowCheck(rule, kind, step) || follows) return mainDm(rule)
  if (kind === 'keyword') return followDm(rule, username, rule.followText)
  if (follows === null) return followDm(rule, username, FOLLOW_UNREADABLE_TEXT)
  return followDm(rule, username, step === 'follow_requested' ? rule.notFollowText || DEFAULT_NOT_FOLLOW_TEXT : rule.followText)
}

/** Where a rule stands with one person. */
export interface PersonRun {
  step: RunStep
  /** The button titles it sent, also ones the owner has renamed since. */
  buttons: string[]
  createdAt: Date
  updatedAt: Date
}

const PERSON_COOLDOWN_MS = PERSON_COOLDOWN_HOURS * 60 * 60 * 1000
const isRecent = (date: Date, now: Date) => now.getTime() - date.getTime() < PERSON_COOLDOWN_MS
/** Lower case, without punctuation and emoji. */
const plainWords = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

const FOLLOWED = /^(ok |oke |okay )?(sudah|udah|sdh|udh|dah|done|followed)( (ku|aku|saya))?( (follow|folow|difollow|followed))?( (ya|kak|min|kok|nih))*$/
const FILLER = /^(dong|donk|kak|ka|min|ya|lagi|gan|sis|bang|plis|please|pls| )*$/

/**
 * The rule whose button this message is: in a pulled conversation a tap is only a message with the button's title.
 * "sudah", "udah follow" or "done" counts as one while a rule waits for the follow. A run that still waits goes before
 * a finished one, then the latest.
 */
export function tappedRule(
  rules: readonly AutoDmRule[],
  runs: ReadonlyMap<string, PersonRun>,
  text: string,
  now: Date,
): { rule: AutoDmRule; typed: boolean } | null {
  const isFollowed = FOLLOWED.test(plainWords(text))
  const tapped = rules.flatMap((rule) => {
    const run = runs.get(rule.id)
    if (!run) return []
    const isButton = text !== '' && [...run.buttons, rule.openerButton, rule.followButton].includes(text)
    const isTyped = isFollowed && rule.followGate && run.step === 'follow_requested' && isRecent(run.updatedAt, now)
    return isButton || isTyped ? [{ rule, run, typed: !isButton }] : []
  })
  const isDone = (run: PersonRun) => Number(run.step === 'main_sent')
  const [first] = tapped.toSorted(
    (a, b) => isDone(a.run) - isDone(b.run) || b.run.updatedAt.getTime() - a.run.updatedAt.getTime(),
  )
  return first ? { rule: first.rule, typed: first.typed } : null
}

/**
 * Whether a DM that matches the rule's keywords is answered, given its run with this person today. An unfinished flow
 * goes on; a finished one only for the keyword by itself ("MAU", "mau dong kak"), so "mau tanya ongkir" stays a chat
 * with the owner. "Kata apa pun" matches every message, so it answers a person once a day.
 */
function answersKeyword(rule: AutoDmRule, run: PersonRun | undefined, text: string, now: Date): boolean {
  if (!run || !isRecent(run.createdAt, now)) return true
  if (rule.matchAny) return false
  if (run.step !== 'main_sent') return true
  const words = plainWords(text)
  return rule.keywords.some((keyword) => {
    const typed = plainWords(keyword)
    return words === typed || (words.startsWith(`${typed} `) && FILLER.test(words.slice(typed.length)))
  })
}

/**
 * The one rule that answers a DM with its keyword, or null. A flow this person hasn't finished today goes first and
 * goes on even when the rule's "Juga balas kalau ada yang DM kata kuncinya" (`dmTrigger`) is off.
 */
export function keywordRule(
  rules: readonly AutoDmRule[],
  runs: ReadonlyMap<string, PersonRun>,
  text: string,
  now: Date,
): AutoDmRule | null {
  const isWaiting = (rule: AutoDmRule) => {
    const run = runs.get(rule.id)
    return run !== undefined && !rule.matchAny && run.step !== 'main_sent' && isRecent(run.createdAt, now)
  }
  const [rule] = rules
    .filter((candidate) => (candidate.dmTrigger || isWaiting(candidate)) && matchesText(candidate, text))
    .toSorted((a, b) => Number(isWaiting(b)) - Number(isWaiting(a)) || byRank(a, b))
  return rule && answersKeyword(rule, runs.get(rule.id), text, now) ? rule : null
}

/** One public reply variation, picked at random so replies don't read like a bot. */
export function pickVariation(variations: readonly string[], random: () => number = Math.random): string {
  return variations[Math.min(variations.length - 1, Math.floor(random() * variations.length))]
}
