import { getLocale, getTranslations } from 'next-intl/server'
import Link from 'next/link'
import { PendingLink } from './pending-link'
import { DM_PLATFORM_NAMES, DmPlatformIcon } from '@/components/dm-platform-icon'
import { Notice } from '@/components/notice'
import { ProfileAvatar } from '@/components/profile-avatar'
import { listAutoDmConversationIds } from '@/lib/auto-dm'
import { getBrandKit } from '@/lib/brand'
import type { Connection } from '@/lib/connection'
import {
  getConversation,
  isReplyWindowOpen,
  listConversations,
  listMessages,
  replyDeadline,
  type Conversation,
  type DmMessage,
} from '@/lib/dm'
import { describeError } from '@/lib/errors'
import { formatListTime, formatShortDateTime } from '@/lib/format'
import { isConversationUnread, type DmPlatform } from '@/lib/inbox-rules'
import { MarkConversationSeen } from './controls'
import { ReplyBox } from './reply-box'
import { ScrollToEnd } from './scroll-to-end'

export type Filter = 'belum' | 'semua'
/** The DM tab also filters on conversations Auto DM talked in. */
export type DmFilter = Filter | 'otomatis'

export interface Brand {
  name: string
  logoUrl: string | null
}

/** What each app calls the owner's connected account; null when it has none. */
export type DmAccounts = Record<DmPlatform, string | null>

/** The brand name and logo replies go out under. A brand kit that fails to load falls back to the username. */
export async function loadBrand(userId: string, accountId: string, instagram: Connection | null): Promise<Brand> {
  const kit = await getBrandKit(userId, accountId).catch((error: unknown) => {
    console.error('[balasan] brand gagal dimuat:', describeError(error))
    return null
  })
  return { name: kit?.name || (instagram ? `@${instagram.username}` : 'Brand'), logoUrl: kit?.logoUrl ?? null }
}

interface Thread {
  conversation: Conversation
  messages: DmMessage[]
  windowOpen: boolean
}

/** Without `platform` the list holds every platform's DMs. */
export function dmHref(filter: DmFilter, platform?: DmPlatform, igsid?: string): string {
  const params = new URLSearchParams()
  if (platform) params.set('platform', platform)
  if (filter !== 'semua') params.set('filter', filter)
  if (igsid) params.set('c', igsid)
  const query = params.toString()
  return query ? `/balasan?${query}` : '/balasan'
}

async function loadThread(userId: string, accountId: string, igsid: string, now: Date): Promise<Thread | null> {
  const [conversation, messages] = await Promise.all([
    getConversation(userId, accountId, igsid),
    listMessages(userId, igsid),
  ])
  if (!conversation) return null

  return { conversation, messages, windowOpen: isReplyWindowOpen(conversation, now) }
}

interface InboxData {
  conversations: Conversation[]
  thread: Thread | null
}

/** The DM list and the open thread. Throws on a database error; the page shows the notice. */
export async function loadInbox(
  userId: string,
  accountId: string,
  filter: DmFilter,
  platform: DmPlatform | undefined,
  selectedId: string | undefined,
  now: Date,
): Promise<InboxData> {
  const [listed, loadedThread] = await Promise.all([
    filter === 'otomatis'
      ? listAutoDmConversationIds(userId, accountId).then((igsids) => listConversations(userId, accountId, false, { igsids, platform }))
      : listConversations(userId, accountId, filter === 'belum', { platform }),
    selectedId ? loadThread(userId, accountId, selectedId, now) : null,
  ])
  return { conversations: listed, thread: loadedThread }
}

interface InboxProps extends InboxData {
  filter: DmFilter
  platform: DmPlatform | undefined
  /** The owner's account per app, named on every row and reply; null while there is only Instagram. */
  accounts: DmAccounts | null
  selectedId: string | undefined
  brand: Brand
  now: Date
}

export async function Inbox({ conversations, thread, filter, platform, accounts, selectedId, brand, now }: InboxProps) {
  const t = await getTranslations('inbox.inbox')
  const EMPTY_LIST: Record<DmFilter, { title?: string; text: string }> = {
  belum: { text: t('noDmsWaitingForAReply') },
  semua: platform === 'tiktok' ? { title: t('noDmsYet'), text: t('noTikTokDmsYet') } : { text: t('noIncomingDmsYet') },
  otomatis: { title: t('noDmsYet'), text: t('noConversationsMatchThisFilter') },
}
  // The open conversation stays in the list after it is answered, so "Belum dibales" doesn't swallow it.
  const list =
    thread && !conversations.some((conversation) => conversation.igsid === thread.conversation.igsid)
      ? [thread.conversation, ...conversations]
      : conversations

  return (
    <section aria-label="DM" className="space-y-3">
      {selectedId && !thread && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {t('conversationNotFound')}
          </p>
      )}
      {list.length === 0 ? (
        <div className="space-y-1 rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
          {EMPTY_LIST[filter].title && <p className="font-medium text-zinc-900">{EMPTY_LIST[filter].title}</p>}
          <p>{EMPTY_LIST[filter].text}</p>
        </div>
      ) : (
        <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white">
          {list.map((conversation) => {
            const isOpen = thread?.conversation.igsid === conversation.igsid
            return (
              <li key={conversation.igsid}>
                <ConversationRow
                  conversation={conversation}
                  href={dmHref(filter, platform, isOpen ? undefined : conversation.igsid)}
                  isOpen={isOpen}
                  showPlatform={accounts !== null}
                  now={now}
                />
                {isOpen && thread && <ThreadView thread={thread} accounts={accounts} brand={brand} />}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

interface ConversationRowProps {
  conversation: Conversation
  href: string
  isOpen: boolean
  showPlatform: boolean
  now: Date
}

async function ConversationRow({ conversation, href, isOpen, showPlatform, now }: ConversationRowProps) {
  const t = await getTranslations('inbox.inbox')
  const locale = await getLocale()
  const name = conversation.name ?? (conversation.username ? `@${conversation.username}` : t(`${conversation.platform}User`))
  // Opening the thread marks it read; until the next load the row still says it was unread.
  const unread = !isOpen && isConversationUnread(conversation)
  return (
    <PendingLink
      href={href}
      scroll={false}
      aria-expanded={isOpen}
      className={`flex items-center gap-3 px-4 py-3 ${isOpen ? 'bg-zinc-50' : 'hover:bg-zinc-50'}`}
    >
      <ProfileAvatar src={conversation.profilePicUrl} name={name} />
      <span className="min-w-0 flex-1 space-y-0.5">
        <span className="flex items-center gap-2">
          <span className={`truncate text-sm text-zinc-900 ${unread ? 'font-semibold' : 'font-medium'}`}>{name}</span>
          {showPlatform && (
            <span className="flex shrink-0 items-center gap-1 text-xs text-zinc-500">
              <DmPlatformIcon platform={conversation.platform} />
              {DM_PLATFORM_NAMES[conversation.platform]}
            </span>
          )}
          {unread && <span className="size-2 shrink-0 rounded-full bg-blue-500" aria-label={t('unread')} />}
        </span>
        <span className={`block truncate text-sm ${unread ? 'text-zinc-800' : 'text-zinc-500'}`}>
          {!conversation.lastFromCustomer && t('you')}
          {conversation.lastText ?? t('attachment')}
        </span>
      </span>
      <time dateTime={conversation.lastMessageAt.toISOString()} className="shrink-0 self-start text-xs text-zinc-500">
        {formatListTime(conversation.lastMessageAt, now, locale)}
      </time>
    </PendingLink>
  )
}

async function ThreadView({ thread, accounts, brand }: { thread: Thread; accounts: DmAccounts | null; brand: Brand }) {
  const t = await getTranslations('inbox.inbox')
  const locale = await getLocale()
  const { conversation, messages } = thread
  const deadline = thread.windowOpen ? replyDeadline(conversation) : null
  const disconnected = conversation.platform === 'tiktok' && !accounts?.tiktok
  const name = conversation.name ?? (conversation.username ? `@${conversation.username}` : t(`${conversation.platform}User`))
  return (
    <div className="space-y-4 border-t border-zinc-100 bg-zinc-50 px-3 py-4 sm:px-5">
      <MarkConversationSeen igsid={conversation.igsid} lastMessageAt={conversation.lastMessageAt.toISOString()} />
      <div className="flex items-center gap-3">
        <ProfileAvatar src={conversation.profilePicUrl} name={name} className="size-11" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-zinc-900">{conversation.name ?? name}</p>
          {conversation.name && conversation.username && <p className="truncate text-xs text-zinc-500">@{conversation.username}</p>}
        </div>
      </div>
      <ScrollToEnd count={messages.length} className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
        {messages.map((message) => (
          <li
            key={message.mid}
            className={`flex items-end gap-2 ${message.fromCustomer ? 'justify-start' : 'justify-end'}`}
          >
            {message.fromCustomer && <ProfileAvatar src={conversation.profilePicUrl} name={name} className="size-7" />}
            <div
              className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-line ${
                message.fromCustomer
                  ? 'rounded-bl-md border border-zinc-200 bg-white text-zinc-900'
                  : 'rounded-br-md bg-accent text-white'
              }`}
            >
              <p className={message.text === null ? 'italic opacity-70' : undefined}>{message.text ?? t('attachment')}</p>
              <time dateTime={message.sentAt.toISOString()} className="mt-1 block text-[11px] opacity-60">
                {formatShortDateTime(message.sentAt, locale)}
              </time>
            </div>
          </li>
        ))}
      </ScrollToEnd>
      {disconnected ? (
        <Notice tone="warning">
          {t.rich('tiktokDisconnected', {
            settings: (chunks) => (
              <Link href="/pengaturan#tiktok-dm" className="font-medium underline">
                {chunks}
              </Link>
            ),
          })}
        </Notice>
      ) : (
        <ReplyBox
          key={conversation.igsid}
          igsid={conversation.igsid}
          platform={conversation.platform}
          windowOpen={thread.windowOpen}
          brand={brand}
        />
      )}
      {accounts && deadline && !disconnected && (
        <p className="text-xs text-zinc-600">
          {t('replyFrom', {
            account: [DM_PLATFORM_NAMES[conversation.platform], accounts[conversation.platform]].filter(Boolean).join(' '),
            time: formatShortDateTime(deadline, locale),
          })}
        </p>
      )}
    </div>
  )
}
