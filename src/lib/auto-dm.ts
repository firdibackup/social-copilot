import 'server-only'
import {
  PERSON_COOLDOWN_HOURS,
  type AnswerKind,
  type AutoDmRule,
  type AutoDmRuleInput,
  type PersonRun,
  type RunStep,
} from './auto-dm-rules'
import type { DmPlatform } from './inbox-rules'
import { db, unwrap } from './supabase'

// ponytail: the "Otomatis" filter reads the conversations of the newest 100 runs; page when automations grow.
const RUN_CONVERSATION_LIMIT = 100
/** Longer than the slowest answer: five Instagram calls of 15 seconds. A process that died frees the person after it. */
const ANSWER_LEASE_SECONDS = 90

interface RuleRow {
  id: string
  platform: DmPlatform
  name: string
  is_active: boolean
  media_id: string | null
  match_any: boolean
  keywords: string[]
  whole_word: boolean
  dm_trigger: boolean
  public_reply: boolean
  public_replies: string[]
  opener: boolean
  opener_text: string
  opener_button: string
  follow_gate: boolean
  follow_text: string
  follow_button: string
  not_follow_text: string
  main_text: string
  link_button: boolean
  link_text: string
  link_url: string
  created_at: string
}

const RULE_COLUMNS =
  'id, platform, name, is_active, media_id, match_any, keywords, whole_word, dm_trigger, public_reply, public_replies, opener, ' +
  'opener_text, opener_button, follow_gate, follow_text, follow_button, not_follow_text, main_text, link_button, link_text, ' +
  'link_url, created_at'

const toRule = (row: RuleRow): AutoDmRule => ({
  id: row.id,
  platform: row.platform,
  isActive: row.is_active,
  createdAt: new Date(row.created_at),
  name: row.name,
  scope: row.media_id === null ? 'all' : 'one',
  mediaId: row.media_id,
  matchAny: row.match_any,
  keywords: row.keywords,
  wholeWord: row.whole_word,
  dmTrigger: row.dm_trigger,
  publicReply: row.public_reply,
  publicReplies: row.public_replies,
  opener: row.opener,
  openerText: row.opener_text,
  openerButton: row.opener_button,
  followGate: row.follow_gate,
  followText: row.follow_text,
  followButton: row.follow_button,
  notFollowText: row.not_follow_text,
  mainText: row.main_text,
  linkButton: row.link_button,
  linkText: row.link_text,
  linkUrl: row.link_url,
})

const toRow = (rule: AutoDmRuleInput) => ({
  platform: rule.platform,
  name: rule.name,
  media_id: rule.scope === 'one' ? rule.mediaId : null,
  match_any: rule.matchAny,
  keywords: rule.keywords,
  whole_word: rule.wholeWord,
  dm_trigger: rule.dmTrigger,
  public_reply: rule.publicReply,
  public_replies: rule.publicReplies,
  opener: rule.opener,
  opener_text: rule.openerText,
  opener_button: rule.openerButton,
  follow_gate: rule.followGate,
  follow_text: rule.followText,
  follow_button: rule.followButton,
  not_follow_text: rule.notFollowText,
  main_text: rule.mainText,
  link_button: rule.linkButton,
  link_text: rule.linkText,
  link_url: rule.linkUrl,
})

/** The account's rules, oldest first; `activeOn` keeps the ones that answer on that platform now. */
export async function listRules(userId: string, accountId: string, activeOn?: DmPlatform): Promise<AutoDmRule[]> {
  let query = db()
    .from('auto_dm_rules')
    .select(RULE_COLUMNS)
    .eq('user_id', userId)
    .eq('account_id', accountId)
    .order('created_at', { ascending: true })
  if (activeOn) query = query.eq('is_active', true).eq('platform', activeOn)
  return (unwrap(await query) as unknown as RuleRow[]).map(toRule)
}

/** Null also for a rule of an account that isn't the connected one. */
export async function getRule(userId: string, accountId: string, id: string): Promise<AutoDmRule | null> {
  const row = unwrap(
    await db()
      .from('auto_dm_rules')
      .select(RULE_COLUMNS)
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle(),
  ) as unknown as RuleRow | null
  return row && toRule(row)
}

/** Inserts when `id` is null (active, under the connected account). Returns false when the rule to update is gone. */
export async function saveRule(
  userId: string,
  accountId: string,
  id: string | null,
  rule: AutoDmRuleInput,
): Promise<boolean> {
  if (id === null) {
    unwrap(await db().from('auto_dm_rules').insert({ user_id: userId, ...toRow(rule) }))
    return true
  }
  const rows = unwrap(
    await db()
      .from('auto_dm_rules')
      .update({ ...toRow(rule), updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .select('id'),
  ) as unknown[]
  return rows.length === 1
}

export async function setRuleActive(userId: string, accountId: string, id: string, active: boolean): Promise<boolean> {
  const rows = unwrap(
    await db()
      .from('auto_dm_rules')
      .update({ is_active: active, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .select('id'),
  ) as unknown[]
  return rows.length === 1
}

/** Its runs go with it. */
export async function deleteRule(userId: string, accountId: string, id: string): Promise<void> {
  unwrap(await db().from('auto_dm_rules').delete().eq('id', id).eq('user_id', userId).eq('account_id', accountId))
}

/** A comment or DM a rule answered, as its card shows it. */
export interface AutoDmRun {
  source: 'comment' | 'dm'
  username: string | null
  text: string
  step: RunStep
  error: string | null
  updatedAt: Date
}

interface RunRow {
  source: 'comment' | 'dm'
  username: string | null
  text: string
  step: RunStep
  error: string | null
  updated_at: string
}

const toRun = (row: RunRow): AutoDmRun => ({
  source: row.source,
  username: row.username,
  text: row.text,
  step: row.step,
  error: row.error,
  updatedAt: new Date(row.updated_at),
})

/** Each rule's most recent run. */
export async function latestRuns(userId: string, ruleIds: readonly string[]): Promise<Map<string, AutoDmRun>> {
  const runs = await Promise.all(
    ruleIds.map(async (ruleId) => {
      const row = unwrap(
        await db()
          .from('auto_dm_runs')
          .select('source, username, text, step, error, updated_at')
          .eq('user_id', userId)
          .eq('rule_id', ruleId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ) as RunRow | null
      return row ? [[ruleId, toRun(row)] as const] : []
    }),
  )
  return new Map(runs.flat())
}

export interface RunClaim {
  source: 'comment'
  triggerId: string
  personId: string | null
  username: string | null
  text: string
}

/** Starts a comment's run unless the comment already started one or the rule answered this person today. */
export async function claimRun(userId: string, ruleId: string, claim: RunClaim): Promise<string | null> {
  const id: unknown = unwrap(
    await db().rpc('claim_auto_dm_run', {
      p_user_id: userId,
      p_rule_id: ruleId,
      p_source: claim.source,
      p_trigger_id: claim.triggerId,
      p_person_id: claim.personId,
      p_username: claim.username,
      p_text: claim.text,
      p_person_hours: PERSON_COOLDOWN_HOURS,
    }),
  )
  return typeof id === 'string' ? id : null
}

/**
 * Where each rule stands with the person of this conversation: their newest run per rule. A comment whose first DM
 * didn't go out has no conversation yet, only the person (`person_id`, the same id).
 */
export async function listPersonRuns(userId: string, igsid: string): Promise<Map<string, PersonRun>> {
  // The id goes into a filter expression, quoted. Instagram's are digits, TikTok's base64-like.
  if (!/^[\w.+/=-]{1,200}$/.test(igsid)) return new Map()
  const rows = unwrap(
    await db()
      .from('auto_dm_runs')
      .select('rule_id, step, buttons, created_at, updated_at')
      .eq('user_id', userId)
      .or(`igsid.eq."${igsid}",person_id.eq."${igsid}"`)
      .order('created_at', { ascending: true }),
  ) as { rule_id: string; step: RunStep; buttons: string[]; created_at: string; updated_at: string }[]
  // Oldest first, so the newest run of a rule is the one that stays.
  return new Map(
    rows.map((row) => [
      row.rule_id,
      { step: row.step, buttons: row.buttons, createdAt: new Date(row.created_at), updatedAt: new Date(row.updated_at) },
    ]),
  )
}

/** The DMs Auto DM itself sent in these conversations. */
export async function listAutoDmMids(userId: string, igsids: readonly string[]): Promise<Set<string>> {
  if (igsids.length === 0) return new Set()
  const rows = unwrap(
    await db().from('auto_dm_runs').select('sent_mids').eq('user_id', userId).in('igsid', [...igsids]),
  ) as { sent_mids: string[] }[]
  return new Set(rows.flatMap((row) => row.sent_mids))
}

export interface AnswerClaim {
  kind: AnswerKind
  mid: string
  igsid: string
  username: string | null
  text: string
  sentAt: Date
}

/**
 * Takes the next answer to this person, so webhook and worker, or two taps, never answer at the same time. Null when
 * the message already has its answer or the one on its way will cover it.
 */
export async function claimAnswer(
  userId: string,
  ruleId: string,
  claim: AnswerClaim,
): Promise<{ id: string; step: RunStep } | null> {
  const [row] = unwrap(
    await db().rpc('claim_auto_dm_answer', {
      p_user_id: userId,
      p_rule_id: ruleId,
      p_tap: claim.kind === 'tap',
      p_mid: claim.mid,
      p_igsid: claim.igsid,
      p_username: claim.username,
      p_text: claim.text,
      p_sent_at: claim.sentAt.toISOString(),
      p_person_hours: PERSON_COOLDOWN_HOURS,
      p_lease_seconds: ANSWER_LEASE_SECONDS,
    }),
  ) as { run_id: string; run_step: RunStep }[]
  return row ? { id: row.run_id, step: row.run_step } : null
}

export interface AnswerResult {
  step: RunStep
  error: string | null
  /** The DM conversation, once the first DM to a commenter is out. */
  igsid?: string | null
  /** Messages the person sent up to here are answered by this. */
  through: Date
  /** The DM that went out, and its tappable buttons; null when none did. */
  sent: { mid: string; buttons: string[] } | null
}

/** Stores how an answer ended. True when a tap came in meanwhile that it doesn't cover: answer again. */
export async function finishAnswer(userId: string, runId: string, result: AnswerResult): Promise<boolean> {
  const goesOn: unknown = unwrap(
    await db().rpc('finish_auto_dm_answer', {
      p_user_id: userId,
      p_run_id: runId,
      p_step: result.step,
      p_error: result.error,
      p_igsid: result.igsid ?? null,
      p_through: result.through.toISOString(),
      p_mid: result.sent?.mid ?? null,
      p_buttons: result.sent?.buttons ?? [],
      p_lease_seconds: ANSWER_LEASE_SECONDS,
    }),
  )
  return goesOn === true
}

/** The conversations Auto DM talked in, for the inbox's "Otomatis" filter. */
export async function listAutoDmConversationIds(userId: string, accountId: string): Promise<string[]> {
  const rows = unwrap(
    await db()
      .from('auto_dm_runs')
      .select('igsid')
      .eq('user_id', userId)
      .eq('account_id', accountId)
      .not('igsid', 'is', null)
      .order('created_at', { ascending: false })
      .limit(RUN_CONVERSATION_LIMIT),
  ) as { igsid: string }[]
  return [...new Set(rows.map((row) => row.igsid))]
}
