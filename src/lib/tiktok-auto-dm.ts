import 'server-only'
import { claimAnswer, claimRun, finishAnswer, listPersonRuns, listRules, type AnswerResult } from './auto-dm'
import { AUTO_DM_FRESH_MS } from './auto-dm-runner'
import { keywordRule, pickRule } from './auto-dm-rules'
import { describeError } from './errors'
import { TikTokApiError } from './tiktok-api'
import { tiktokDmLogin, TikTokReconnectError } from './tiktok-connection'
import type { TikTokComment, TikTokEvent, TikTokMessage } from './tiktok-dm'
import type { TikTokRecipient } from './tiktok-dm-api'
import { sendAndRecordTikTokDm } from './tiktok-dm-send'

interface Account {
  userId: string
  accountId: string
}

const RECONNECT = 'Login DM TikTok kedaluwarsa atau dicabut. Hubungkan ulang di Pengaturan.'

/** What the rule card shows for a failed step; the log gets the detail. */
async function failureText(userId: string, error: unknown): Promise<string> {
  console.error('[tiktok-dm] Auto DM gagal:', describeError(error))
  if (error instanceof TikTokReconnectError) return RECONNECT
  if (error instanceof TikTokApiError) {
    if (error.isInvalidToken) {
      await tiktokDmLogin.markNeedsReconnect(userId).catch(() => {})
      return RECONNECT
    }
    if (error.isRefusal) return `TikTok menolak: ${error.message}`
  }
  return 'TikTok atau database tidak bisa dihubungi.'
}

/** Sends the rule's one message; whatever happens ends on its run. */
async function answer(
  account: Account,
  runId: string,
  person: { id: string; username: string | null },
  recipient: TikTokRecipient,
  text: string,
): Promise<void> {
  const startedAt = new Date()
  let result: AnswerResult
  try {
    const mid = await sendAndRecordTikTokDm(account, person, recipient, text)
    result = { step: 'main_sent', error: null, igsid: person.id, through: new Date(), sent: { mid, buttons: [] } }
  } catch (error) {
    result = { step: 'failed', error: await failureText(account.userId, error), through: startedAt, sent: null }
  }
  await finishAnswer(account.userId, runId, result)
}

async function onMessage(account: Account, message: TikTokMessage): Promise<void> {
  const { mid, personId, threadId, username, fromCustomer, text, sentAt } = message
  const now = new Date()
  if (!fromCustomer || !text || !threadId || now.getTime() - sentAt.getTime() > AUTO_DM_FRESH_MS) return
  const rules = await listRules(account.userId, account.accountId, 'tiktok')
  if (rules.length === 0) return
  const rule = keywordRule(rules, await listPersonRuns(account.userId, personId), text, now)
  if (!rule) return
  const run = await claimAnswer(account.userId, rule.id, { kind: 'keyword', mid, igsid: personId, username, text, sentAt })
  if (run) await answer(account, run.id, { id: personId, username }, { threadId }, rule.mainText)
}

async function onComment(account: Account, comment: TikTokComment): Promise<void> {
  const rules = await listRules(account.userId, account.accountId, 'tiktok')
  const rule = pickRule(rules, { mediaId: null, text: comment.text })
  if (!rule) return
  const { id, personId, username, text } = comment
  const runId = await claimRun(account.userId, rule.id, { source: 'comment', triggerId: id, personId, username, text })
  if (runId) await answer(account, runId, { id: personId, username }, { commentId: id }, rule.mainText)
}

/** Answers one webhook event with the account's active TikTok rules. Runs after the webhook answered, so never throws. */
export async function runTikTokAutoDm(account: Account, event: TikTokEvent): Promise<void> {
  try {
    await (event.kind === 'message' ? onMessage(account, event.message) : onComment(account, event.comment))
  } catch (error) {
    console.error('[tiktok-dm] pemicu gagal diproses:', describeError(error))
  }
}
