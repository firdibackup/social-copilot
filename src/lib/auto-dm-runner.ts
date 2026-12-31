import 'server-only'
import { claimAnswer, claimRun, finishAnswer, listPersonRuns, listRules, type AnswerClaim, type AnswerResult } from './auto-dm'
import {
  keywordRule,
  needsFollowCheck,
  nextDm,
  pickRule,
  pickVariation,
  ruleIdFromPayload,
  tappedRule,
  type AutoDmRule,
  type OutgoingDm,
  type RunStep,
} from './auto-dm-rules'
import { recordOwnReply, type CommentInput } from './comments'
import { getPublishingAccount, markNeedsReconnect, NeedsReconnectError, type PublishingAccount } from './connection'
import { getConversation, recordMessage, recordPrivateReply } from './dm'
import type { MessageEvent, PostbackEvent } from './dm-webhook'
import { describeError } from './errors'
import { DM_APPROVED } from './inbox-rules'
import { fetchFollowsBusiness, InstagramApiError, replyToComment, sendAutoDm } from './instagram'

/**
 * What one webhook or pull brought that an Auto DM rule may answer: only what was stored for the first time.
 * `ownerAnswered`: the owner wrote back since, so only a tap on a button still gets its answer.
 */
export type AutoDmTrigger =
  | { kind: 'comment'; comment: CommentInput }
  | { kind: 'dm'; message: MessageEvent; ownerAnswered?: boolean }
  | { kind: 'postback'; postback: PostbackEvent }

/** Auto DM answers a DM or comment the worker pulled only this long after it was sent: never an old one. */
export const AUTO_DM_FRESH_MS = 10 * 60 * 1000
/** Taps this soon after a follow check began are the same burst: nobody opens the profile, follows and taps again faster. */
const BURST_MS = 3000
const FOLLOW_RETRY_MS = 1000
const SEND_RETRY_MS = 3000

const RECONNECT = 'Token Instagram kedaluwarsa atau dicabut. Hubungkan ulang di Pengaturan.'

/** What the rule card shows for a failed step; the log gets the detail. */
async function failureText(userId: string, error: unknown): Promise<string> {
  console.error('[auto-dm] langkah gagal:', describeError(error))
  if (error instanceof NeedsReconnectError) return RECONNECT
  if (error instanceof InstagramApiError) {
    if (!error.isInvalidToken) return `Instagram menolak: ${error.message}`
    await markNeedsReconnect(userId).catch(() => {})
    return RECONNECT
  }
  return 'Instagram atau database tidak bisa dihubungi.'
}

/** The DM is out: a failed write only loses it from the inbox until the webhook echo or a pull brings it. */
async function keep(write: () => Promise<unknown>): Promise<void> {
  try {
    await write()
  } catch (error) {
    console.error('[auto-dm] DM terkirim tapi gagal disimpan:', describeError(error))
  }
}

/**
 * Sends a DM, once more when Instagram turned it down for being too busy. Only then is it sure that nothing went out:
 * after a timeout the person may have it already, and a second one would be a duplicate.
 */
async function send(
  account: PublishingAccount,
  recipient: Parameters<typeof sendAutoDm>[2],
  message: OutgoingDm,
): ReturnType<typeof sendAutoDm> {
  const attempt = () => sendAutoDm(account.accessToken, account.instagramUserId, recipient, message)
  try {
    return await attempt()
  } catch (error) {
    if (!(error instanceof InstagramApiError) || !error.isRateLimited) throw error
  }
  await new Promise((resolve) => setTimeout(resolve, SEND_RETRY_MS))
  return attempt()
}

/** A public reply under the comment's thread. Returns why it failed, without stopping the DM. */
async function replyPublicly(
  userId: string,
  accountId: string,
  account: PublishingAccount,
  rule: AutoDmRule,
  comment: CommentInput,
): Promise<string | null> {
  const text = pickVariation(rule.publicReplies)
  const parentId = comment.parentId ?? comment.id
  let replyId: string
  try {
    replyId = await replyToComment(account.accessToken, parentId, text)
  } catch (error) {
    return `Balasan komentar gagal. ${await failureText(userId, error)}`
  }
  await keep(() => recordOwnReply(userId, accountId, { id: replyId, mediaId: comment.mediaId, parentId, text }))
  return null
}

async function onComment(userId: string, accountId: string, rules: AutoDmRule[], comment: CommentInput): Promise<void> {
  if (comment.isFromOwner) return
  const rule = pickRule(rules, { mediaId: comment.mediaId, text: comment.text })
  if (!rule) return
  const runId = await claimRun(userId, rule.id, {
    source: 'comment',
    triggerId: comment.id,
    personId: comment.fromId,
    username: comment.username,
    text: comment.text,
  })
  if (!runId) return

  let result: AnswerResult
  try {
    const account = await getPublishingAccount(userId)
    const replyError = rule.publicReply ? await replyPublicly(userId, accountId, account, rule, comment) : null
    // Instagram answers this only for a commenter who wrote a DM before; the others get the follow request.
    const follows =
      comment.fromId && needsFollowCheck(rule, 'keyword', 'started')
        ? await fetchFollowsBusiness(account.accessToken, comment.fromId).catch(() => null)
        : null
    const planned = nextDm(rule, account.username, { kind: 'keyword', step: 'started', follows })
    const sent = await send(account, { comment_id: comment.id }, planned.message)
    await keep(() => recordPrivateReply(userId, { commentId: comment.id, username: comment.username }, sent, planned.message.text))
    result = {
      step: planned.step,
      error: replyError,
      igsid: sent.recipientId,
      through: new Date(),
      sent: { mid: sent.messageId, buttons: tapTitles(planned.message) },
    }
  } catch (error) {
    result = { step: 'failed', error: await failureText(userId, error), through: new Date(), sent: null }
  }
  await finishAnswer(userId, runId, result)
}

const tapTitles = (message: OutgoingDm) =>
  message.buttons.flatMap((button) => (button.type === 'postback' ? [button.title] : []))

const recordSent = (userId: string, igsid: string, messageId: string, text: string) =>
  keep(() => recordMessage(userId, { mid: messageId, igsid, fromCustomer: false, text, sentAt: new Date() }))

async function onDm(
  userId: string,
  accountId: string,
  rules: AutoDmRule[],
  message: MessageEvent,
  ownerAnswered: boolean,
): Promise<void> {
  if (!message.fromCustomer || !message.text) return
  const { mid, igsid, text, sentAt } = message
  const now = new Date()
  const runs = await listPersonRuns(userId, igsid)
  const tapped = tappedRule(rules, runs, text, now)
  if (tapped && !(tapped.typed && ownerAnswered)) {
    return answerPerson(userId, tapped.rule, { kind: 'tap', mid, igsid, username: null, text, sentAt })
  }
  if (ownerAnswered) return
  const rule = keywordRule(rules, runs, text, now)
  if (!rule) return
  const username = (await getConversation(userId, accountId, igsid))?.username ?? null
  await answerPerson(userId, rule, { kind: 'keyword', mid, igsid, username, text, sentAt })
}

/** A tap on the opener or "Sudah follow". A paused or deleted rule leaves it unanswered. */
async function onPostback(userId: string, rules: AutoDmRule[], postback: PostbackEvent): Promise<void> {
  const ruleId = ruleIdFromPayload(postback.payload)
  const rule = ruleId ? rules.find((candidate) => candidate.id === ruleId) : undefined
  if (!rule) return
  const { mid, igsid, title, sentAt } = postback
  await answerPerson(userId, rule, { kind: 'tap', mid, igsid, username: null, text: title, sentAt })
}

/** Answers a keyword DM or a tap, and again while taps came in that the last answer was too early for. */
async function answerPerson(userId: string, rule: AutoDmRule, claim: AnswerClaim): Promise<void> {
  const run = await claimAnswer(userId, rule.id, claim)
  if (!run) return
  let { step } = run
  let { kind } = claim
  for (;;) {
    const result = await sendNext(userId, rule, claim.igsid, kind, step)
    if (!(await finishAnswer(userId, run.id, result))) return
    // Only taps are left for a running answer to pick up.
    kind = 'tap'
    step = result.step
  }
}

/** Sends the next DM of the flow; whatever happens ends on its run. */
async function sendNext(
  userId: string,
  rule: AutoDmRule,
  igsid: string,
  kind: AnswerClaim['kind'],
  step: RunStep,
): Promise<AnswerResult> {
  const startedAt = new Date()
  try {
    const account = await getPublishingAccount(userId)
    const { follows, error, checkedAt } = needsFollowCheck(rule, kind, step)
      ? await readFollows(userId, account.accessToken, igsid)
      : { follows: null, error: null, checkedAt: Date.now() }
    const planned = nextDm(rule, account.username, { kind, step, follows })
    const sent = await send(account, { id: igsid }, planned.message)
    const sentAt = Date.now()
    await recordSent(userId, igsid, sent.messageId, planned.message.text)
    const answeredThrough = () => {
      const burstEnd = checkedAt + BURST_MS
      if (planned.step === 'main_sent') return Math.max(sentAt, burstEnd)
      // "Belum follow" brings the button they already had; a first DM brings a new one, and its tap may come at once.
      return kind === 'tap' && step === 'follow_requested' ? burstEnd : Math.min(sentAt, burstEnd)
    }
    return {
      step: planned.step,
      error,
      through: new Date(answeredThrough()),
      sent: { mid: sent.messageId, buttons: tapTitles(planned.message) },
    }
  } catch (error) {
    return { step: 'failed', error: await failureText(userId, error), through: startedAt, sent: null }
  }
}

/** Whether the person follows, read once more when Instagram doesn't say. Throws when the token is dead. */
async function readFollows(
  userId: string,
  accessToken: string,
  igsid: string,
): Promise<{ follows: boolean | null; error: string | null; checkedAt: number }> {
  let checkedAt = Date.now()
  const read = () => fetchFollowsBusiness(accessToken, igsid)
  const isDeadToken = (error: unknown) => error instanceof InstagramApiError && error.isInvalidToken
  try {
    return { follows: await read(), error: null, checkedAt }
  } catch (error) {
    if (isDeadToken(error)) throw error
  }
  await new Promise((resolve) => setTimeout(resolve, FOLLOW_RETRY_MS))
  checkedAt = Date.now()
  try {
    return { follows: await read(), error: null, checkedAt }
  } catch (error) {
    if (isDeadToken(error)) throw error
    return { follows: null, error: `Status follow tidak terbaca. ${await failureText(userId, error)}`, checkedAt }
  }
}

function answer(userId: string, accountId: string, rules: AutoDmRule[], trigger: AutoDmTrigger): Promise<void> {
  if (trigger.kind === 'comment') return onComment(userId, accountId, rules, trigger.comment)
  if (trigger.kind === 'dm') return onDm(userId, accountId, rules, trigger.message, trigger.ownerAnswered === true)
  return onPostback(userId, rules, trigger.postback)
}

/**
 * Answers what one webhook brought with the account's active rules, in order. Runs after the webhook has answered
 * Meta, so it never throws: a failed step lands on its run, anything else in the log.
 */
export async function runAutoDm(userId: string, accountId: string, triggers: readonly AutoDmTrigger[]): Promise<void> {
  if (!DM_APPROVED || triggers.length === 0) return
  let rules: AutoDmRule[]
  try {
    rules = await listRules(userId, accountId, 'instagram')
  } catch (error) {
    console.error('[auto-dm] aturan gagal dimuat:', describeError(error))
    return
  }
  if (rules.length === 0) return
  for (const trigger of triggers) {
    try {
      await answer(userId, accountId, rules, trigger)
    } catch (error) {
      console.error('[auto-dm] pemicu gagal diproses:', describeError(error))
    }
  }
}
