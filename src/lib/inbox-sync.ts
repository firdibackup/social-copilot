import 'server-only'
import { listAutoDmMids } from './auto-dm'
import { AUTO_DM_FRESH_MS, runAutoDm, type AutoDmTrigger } from './auto-dm-runner'
import { getCurrentPeriod } from './billing'
import {
  claimDmSync,
  claimWebhookSubscription,
  delayDmPoll,
  getPublishingAccount,
  getValidAccessToken,
  markNeedsReconnect,
  markWebhooksSubscribed,
  NeedsReconnectError,
  releaseDmSync,
  type DmPoll,
} from './connection'
import { listConversations, listStoredMids, markProfileTried, recordMessage, saveProfile, type Conversation } from './dm'
import type { MessageEvent } from './dm-webhook'
import { describeError } from './errors'
import { isProfileStale } from './inbox-rules'
import {
  fetchCustomerProfile,
  InstagramApiError,
  listInstagramConversations,
  subscribeToWebhooks,
  type InstagramConversation,
} from './instagram'
import { mapLimit } from './map-limit'

const SUBSCRIBE_RETRY_MS = 60 * 60 * 1000
const PROFILE_CONCURRENCY = 4
/** Opening the DM tab or Muat ulang reads Instagram's conversations again only this long after the last pull. */
const DM_SYNC_COOLDOWN_MS = 10 * 60 * 1000
// ponytail: the 100 newest conversations, as many as the inbox lists; page further when inboxes outgrow it.
const MAX_CONVERSATIONS = 100
const IMPORT_CONCURRENCY = 4
const SECOND_MS = 1000
/** The worker's look for new DMs: Instagram answers this in about 3 seconds, the 100 conversations in 20 to 25. */
const POLL_CONVERSATIONS = 5
const POLL_MESSAGES = 10
/** After a failed look, more people may have written than the newest few. */
const CATCH_UP_CONVERSATIONS = 25
const behind = new Set<string>()

export async function ensureWebhookSubscription(userId: string): Promise<void> {
  try {
    const scopes = await claimWebhookSubscription(userId, SUBSCRIBE_RETRY_MS)
    if (!scopes) return
    await subscribeToWebhooks(await getValidAccessToken(userId), scopes)
    await markWebhooksSubscribed(userId)
  } catch (error) {
    if (error instanceof NeedsReconnectError) return
    if (error instanceof InstagramApiError && error.isInvalidToken) {
      await markNeedsReconnect(userId).catch(() => {})
      return
    }
    console.error('[balasan] langganan webhook gagal:', describeError(error))
  }
}

/** The conversations whose customer profile was never read, or was read over 3 days ago. */
export function profilesToRead(conversations: readonly Conversation[], now: Date): Conversation[] {
  return conversations.filter((conversation) => isProfileStale(conversation.profileFetchedAt, now))
}

/**
 * Reads the profiles of `conversations` from Instagram and stores them. Returns the conversations with what was read,
 * so the page shows them right away. A profile Instagram refuses waits 3 days; the rest of the batch goes on.
 */
export async function readProfiles(userId: string, conversations: readonly Conversation[]): Promise<Conversation[]> {
  if (conversations.length === 0) return []
  let accessToken: string
  try {
    accessToken = await getValidAccessToken(userId)
  } catch (error) {
    if (!(error instanceof NeedsReconnectError)) console.error('[balasan] token untuk profil gagal:', describeError(error))
    return []
  }
  const results = await mapLimit(conversations, PROFILE_CONCURRENCY, async (conversation) => {
    try {
      const profile = await fetchCustomerProfile(accessToken, conversation.igsid)
      await saveProfile(userId, conversation.igsid, profile)
      return {
        ...conversation,
        // A private reply's conversation keeps the username from the comment when Instagram gives none.
        username: profile.username ?? conversation.username,
        name: profile.name ?? conversation.name,
        profilePicUrl: profile.profilePicUrl,
        profileFetchedAt: new Date(),
      }
    } catch (error) {
      if (error instanceof InstagramApiError && error.isInvalidToken) await markNeedsReconnect(userId).catch(() => {})
      else console.error('[balasan] profil pelanggan gagal diambil:', describeError(error))
      await markProfileTried(userId, conversation.igsid).catch(() => {})
      return null
    }
  })
  return results.filter((conversation) => conversation !== null)
}

/** The messages of `remote` not stored yet, oldest first, the order they were sent. */
export function newMessages(remote: readonly InstagramConversation[], storedMids: ReadonlySet<string>): MessageEvent[] {
  return remote
    .flatMap((conversation) => conversation.messages)
    .filter((message) => !storedMids.has(message.mid))
    .sort((a, b) => a.sentAt.getTime() - b.sentAt.getTime())
}

/** The newly stored DMs customers sent just now, the only ones Auto DM may answer. */
export function freshMessages(added: readonly MessageEvent[], now: Date): MessageEvent[] {
  return added.filter((message) => message.fromCustomer && now.getTime() - message.sentAt.getTime() < AUTO_DM_FRESH_MS)
}

/** `fresh` for Auto DM, with whether the owner wrote back since; Auto DM's own DMs (`autoMids`) don't count. */
export function dmTriggers(
  remote: readonly InstagramConversation[],
  fresh: readonly MessageEvent[],
  autoMids: ReadonlySet<string>,
): AutoDmTrigger[] {
  return fresh.map((message) => {
    const conversation = remote.find(({ igsid }) => igsid === message.igsid)
    const ownerAnswered = conversation?.messages.some(
      (other) => !other.fromCustomer && other.sentAt >= message.sentAt && !autoMids.has(other.mid),
    )
    return { kind: 'dm', message, ownerAnswered: ownerAnswered === true }
  })
}

/**
 * Stores the messages Instagram has that the webhook never brought, and lets Auto DM answer the fresh ones. Messages
 * are keyed on `mid`, so whoever stores one first, webhook or pull, is the only one to answer it.
 */
async function pullDms(userId: string, conversations: number, perConversation?: number): Promise<MessageEvent[]> {
  const account = await getPublishingAccount(userId)
  const remote = await listInstagramConversations(account.accessToken, account.instagramUserId, conversations, perConversation)
  const sent = remote.flatMap((conversation) => conversation.messages.map((message) => message.sentAt.getTime()))
  if (sent.length === 0) return []
  // Instagram's times drop the milliseconds the webhook keeps, so a stored copy is never older than this.
  const since = new Date(Math.min(...sent) - SECOND_MS)
  const storedMids = await listStoredMids(userId, remote.map((conversation) => conversation.igsid), since)
  const missing = newMessages(remote, storedMids)
  // Everything Auto DM needs is read before storing: a stored message is never offered again.
  const people = new Set(freshMessages(missing, new Date()).map((message) => message.igsid))
  const answers = people.size > 0 && (await getCurrentPeriod(userId)) !== null
  const autoMids = answers ? await listAutoDmMids(userId, [...people]) : new Set<string>()
  const failures: unknown[] = []
  const isNew = await mapLimit(missing, IMPORT_CONCURRENCY, (message) =>
    recordMessage(userId, message).catch((error: unknown) => {
      failures.push(error)
      return false
    }),
  )
  const added = missing.filter((_, index) => isNew[index])
  if (answers) {
    await runAutoDm(userId, account.instagramUserId, dmTriggers(remote, freshMessages(added, new Date()), autoMids))
  }
  // The next pull brings what wasn't stored.
  if (failures.length > 0) throw failures[0]
  return added
}

/**
 * The worker's look at one claimed connection. While the owner has the DM tab open it also brings the whole inbox
 * (every 10 minutes at most) and the customers' names and photos, so none of that holds up the owner's replies.
 */
export async function pollDms({ userId, watched }: DmPoll): Promise<void> {
  try {
    const count = behind.has(userId) ? CATCH_UP_CONVERSATIONS : POLL_CONVERSATIONS
    const added = await pullDms(userId, count, POLL_MESSAGES)
    behind.delete(userId)
    const synced = watched && (await syncConversations(userId)) !== 'cooldown'
    if (added.length === 0 && !synced) return
    const { instagramUserId } = await getPublishingAccount(userId)
    const people = new Set(added.map((message) => message.igsid))
    const conversations = await listConversations(userId, instagramUserId, false)
    const shown = synced ? conversations : conversations.filter(({ igsid }) => people.has(igsid))
    await readProfiles(userId, profilesToRead(shown, new Date()))
  } catch (error) {
    if (error instanceof NeedsReconnectError) return
    if (error instanceof InstagramApiError && error.isInvalidToken) {
      await markNeedsReconnect(userId)
      return
    }
    behind.add(userId)
    await delayDmPoll(userId, error)
    throw error
  }
}

export interface DmSyncResult {
  /** Messages that weren't stored yet. */
  messages: number
}

/**
 * Pulls the whole inbox: chats from before the account was connected, or while nothing brought them. Answers
 * 'cooldown' when a pull started less than 10 minutes ago; a failed pull frees its claim.
 */
export async function syncConversations(userId: string): Promise<DmSyncResult | 'cooldown'> {
  if (!(await claimDmSync(userId, DM_SYNC_COOLDOWN_MS))) return 'cooldown'
  try {
    return { messages: (await pullDms(userId, MAX_CONVERSATIONS)).length }
  } catch (error) {
    await releaseDmSync(userId).catch((releaseError: unknown) =>
      console.error('[balasan] klaim tarik DM gagal dilepas:', describeError(releaseError)),
    )
    throw error
  }
}
