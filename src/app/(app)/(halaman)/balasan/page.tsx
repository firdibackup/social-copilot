import { inboxLoadError } from './action-utils'
import { IntlMessages } from '@/i18n/client-messages'
import { getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense, type ReactNode } from 'react'
import { DM_PLATFORM_NAMES, DmPlatformIcon } from '@/components/dm-platform-icon'
import { LoadingState } from '@/components/loading-state'
import { Lock, Plus } from 'lucide-react'
import { Notice } from '@/components/notice'
import { requireAccount } from '@/lib/auth'
import { latestRuns, listRules } from '@/lib/auto-dm'
import { getConnection, type Connection } from '@/lib/connection'
import { dmVersion } from '@/lib/dm'
import { describeError } from '@/lib/errors'
import { COMMENTS_SCOPE, MESSAGES_SCOPE } from '@/lib/instagram'
import { DM_APPROVED, DM_PLATFORMS, type DmPlatform } from '@/lib/inbox-rules'
import { firstValue, type SearchParams } from '@/lib/params'
import { THREADS_REPLIES_SCOPE } from '@/lib/threads'
import { getThreadsConnection, type ThreadsConnection } from '@/lib/threads-connection'
import type { TikTokConnection } from '@/lib/tiktok-connection'
import type { CommentPlatform } from './comment-item'
import { Comments, commentsHref, loadComments, type CommentsData } from './comments'
import { FilterSelect, LiveDms, RefreshButton, type Pull } from './controls'
import { AutoDmRules, type RuleCard } from './auto-dm-rules'
import { InstagramNotice, RECONNECT_LINK } from './instagram-notice'
import { dmHref, Inbox, loadBrand, loadInbox, type Brand, type DmAccounts, type DmFilter, type Filter } from './inbox'
import { loadThreadsComments, ThreadsComments, type ThreadsCommentsData } from './threads-comments'
import { PendingLink } from './pending-link'
import { loadTikTokDm } from './tiktok-dm'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('inbox.page')
  return { title: t('replies') }
}

type Tab = 'dm' | 'komentar'

interface BalasanPageProps {
  searchParams: Promise<SearchParams>
}

export default async function BalasanPage({ searchParams }: BalasanPageProps) {
  const t = await getTranslations('inbox.page')
  return (
    <IntlMessages namespaces={['common', 'inbox']}>
    <div className="space-y-8">
      <Suspense fallback={<LoadingState variant="page" label={t('loadingReplies')} />}>
        <BalasanView searchParams={searchParams} />
      </Suspense>
    </div>
    </IntlMessages>
  )
}

async function BalasanView({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const t = await getTranslations('inbox.page')
  const params = await searchParams
  await connection()
  const { userId, accountId } = await requireAccount()
  const tabParam = firstValue(params.tab)
  // While DMs are locked Komentar opens by default; ?tab=dm shows the locked tab.
  const tab: Tab = tabParam === 'komentar' || (!DM_APPROVED && tabParam !== 'dm') ? 'komentar' : 'dm'
  const filterParam = firstValue(params.filter)
  const filter: Filter = filterParam === 'semua' ? 'semua' : 'belum'
  // DM opens on every conversation, so an answered one doesn't leave the list; Komentar still opens on the unanswered.
  const dmFilter: DmFilter = filterParam === 'belum' || filterParam === 'otomatis' ? filterParam : 'semua'
  const platform: CommentPlatform = tab === 'komentar' && firstValue(params.platform) === 'threads' ? 'threads' : 'instagram'
  const now = new Date()

  const [instagramResult, threads, tiktok] = await Promise.all([
    getConnection(userId).then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error }),
    ),
    getThreadsConnection(userId, accountId).catch((error) => {
      console.error('[balasan] koneksi Threads gagal dimuat:', describeError(error))
      return null
    }),
    DM_APPROVED ? loadTikTokDm(userId, accountId) : null,
  ])
  const dmPlatformParam = firstValue(params.platform)
  const dmPlatform: DmPlatform | undefined =
    tiktok && tab === 'dm' && (dmPlatformParam === 'instagram' || dmPlatformParam === 'tiktok') ? dmPlatformParam : undefined
  if (instagramResult.error) {
    console.error('[balasan] koneksi gagal dimuat:', describeError(instagramResult.error))
    return <Notice tone="warning">{await inboxLoadError(instagramResult.error)}</Notice>
  }
  const instagram: Connection | null = instagramResult.value
  // Threads only adds a view to Komentar: without it the page works as before.
  const brand = await loadBrand(userId, accountId, instagram)
  const threadsPull = threads?.status === 'active' && threads.scopes.includes(THREADS_REPLIES_SCOPE)
  const pull: Pull =
    tab === 'komentar' && platform === 'threads'
      ? threadsPull
        ? 'threads'
        : null
      : dmPlatform === 'tiktok' || instagram?.status !== 'active'
        ? null
        : tab === 'dm'
          ? DM_APPROVED && instagram.scopes.includes(MESSAGES_SCOPE) ? 'dm' : null
          : instagram.scopes.includes(COMMENTS_SCOPE)
            ? 'komentar'
            : null

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{t('replies')}</h1>
          <p className="text-zinc-500">
            {tiktok ? t('introWithTikTok') : t('incomingInstagramDmsAndCommentsAiHelpsWriteDrafts')}
            </p>
        </div>
        <RefreshButton key={`${tab}-${platform}`} pull={pull} />
      </header>

      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-zinc-200">
        <nav data-tour="balasan-jenis" aria-label={t('replyType')} className="flex gap-6">
          <TabLink href={DM_APPROVED ? dmHref(dmFilter, dmPlatform) :'/balasan?tab=dm'} active={tab === 'dm'} label="DM" locked={!DM_APPROVED} />
          <TabLink href={commentsHref(filter)} active={tab === 'komentar'} label={t('comments')} />
        </nav>
        <div className="flex items-center gap-2 pb-2">
          {(DM_APPROVED || tab === 'komentar') && <FilterSelect
            value={tab === 'dm' ? dmFilter : filter}
            hrefs={
              tab === 'dm'
                ? { semua: dmHref('semua', dmPlatform), belum: dmHref('belum', dmPlatform), otomatis: dmHref('otomatis', dmPlatform) }
                : { belum: commentsHref('belum', undefined, platform), semua: commentsHref('semua', undefined, platform) }
            }
          />}
          {DM_APPROVED ? (
            <Link
              href="/balasan/auto-dm"
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800"
            >
              <Plus size={16} aria-hidden="true" />
              Auto DM
            </Link>
          ) : (
            <span
              title={t('dmLocked')}
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg bg-zinc-100 px-3 py-1.5 text-sm font-medium text-zinc-400"
            >
              <Lock size={14} aria-hidden="true" />
              Auto DM
            </span>
          )}
        </div>
      </div>

      {tab === 'dm' && !DM_APPROVED ? (
        <Notice tone="warning">{t('dmLocked')}</Notice>
      ) : tab === 'dm' ? (
        <div className="space-y-8">
          {tiktok && (
            <nav aria-label={t('dmPlatform')} className="flex flex-wrap gap-2">
              <PlatformLink href={dmHref(dmFilter)} active={!dmPlatform} label={t('allPlatforms')} />
              {DM_PLATFORMS.map((name) => (
                <PlatformLink
                  key={name}
                  href={dmHref(dmFilter, name)}
                  active={dmPlatform === name}
                  icon={<DmPlatformIcon platform={name} />}
                  label={DM_PLATFORM_NAMES[name]}
                />
              ))}
            </nav>
          )}
          {dmPlatform !== 'tiktok' && <InstagramNotice instagram={instagram} scope={MESSAGES_SCOPE} />}
          {tiktok && dmPlatform !== 'instagram' && (
            <TikTokNotice connection={tiktok.connection} chosen={dmPlatform === 'tiktok'} />
          )}
          <DmTab
            userId={userId}
            accountId={accountId}
            filter={dmFilter}
            platform={dmPlatform}
            accounts={
              tiktok && {
                instagram: instagram ? `@${instagram.username}` : null,
                tiktok: tiktok.connection?.displayName ?? null,
              }
            }
            params={params}
            brand={brand}
            now={now}
          />
          <RulesSection
            userId={userId}
            accountId={accountId}
            username={instagram?.username ?? t('yourAccount')}
            showPlatform={tiktok !== null}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <nav data-tour="balasan-platform" aria-label={t('commentPlatform')} className="flex flex-wrap gap-2">
            <PlatformLink
              href={commentsHref(filter)}
              active={platform === 'instagram'}
              label={instagram ? `Instagram @${instagram.username}` : 'Instagram'}
            />
            <PlatformLink
              href={commentsHref(filter, undefined, 'threads')}
              active={platform === 'threads'}
              label={threads ? `Threads @${threads.username}` : 'Threads'}
            />
          </nav>
          {platform === 'threads' ? (
            <ThreadsCommentsTab
              userId={userId}
              accountId={accountId}
              filter={filter}
              params={params}
              brand={brand}
              now={now}
              threads={threads}
            />
          ) : (
            <CommentsTab
              userId={userId}
              accountId={accountId}
              filter={filter}
              params={params}
              brand={brand}
              now={now}
              instagram={instagram}
            />
          )}
        </div>
      )}
    </div>
  )
}

function PlatformLink({ href, active, label, icon }: { href: string; active: boolean; label: string; icon?: ReactNode }) {
  return (
    <PendingLink
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm max-md:min-h-11 ${active ? 'bg-zinc-900 text-white' : 'border border-zinc-200 text-zinc-600 hover:bg-zinc-50'}`}
    >
      {icon}
      {label}
    </PendingLink>
  )
}

function TabLink({ href, active, label, locked = false }: { href: string; active: boolean; label: string; locked?: boolean }) {
  return (
    <PendingLink
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`-mb-px border-b-2 pb-2.5 text-sm font-medium ${
        active ? 'border-accent text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-900'
      }`}
    >
      <span className="inline-flex items-center gap-1">{locked && <Lock size={13} aria-hidden="true" />}{label}</span>
    </PendingLink>
  )
}

interface TabProps {
  userId: string
  accountId: string
  filter: Filter
  params: SearchParams
  brand: Brand
  now: Date
}

interface DmTabProps extends Omit<TabProps, 'filter'> {
  filter: DmFilter
  platform: DmPlatform | undefined
  accounts: DmAccounts | null
}

async function DmTab({ userId, accountId, filter, platform, accounts, params, brand, now }: DmTabProps) {
  const selectedId = firstValue(params.c)
  let data: Awaited<ReturnType<typeof loadInbox>>
  let version: string
  try {
    // Read first: a message stored meanwhile then shows as a newer version, never as one already on screen.
    version = await dmVersion(userId, accountId)
    data = await loadInbox(userId, accountId, filter, platform, selectedId, now)
  } catch (error) {
    console.error('[balasan] DM gagal dimuat:', describeError(error))
    return <Notice tone="warning">{await inboxLoadError(error)}</Notice>
  }
  return (
    <>
      <LiveDms version={version} />
      <Inbox {...data} filter={filter} platform={platform} accounts={accounts} selectedId={selectedId} brand={brand} now={now} />
    </>
  )
}

interface RulesSectionProps {
  userId: string
  accountId: string
  username: string
  showPlatform: boolean
}

async function RulesSection({ userId, accountId, username, showPlatform }: RulesSectionProps) {
  let cards: RuleCard[]
  try {
    const rules = await listRules(userId, accountId)
    const runs = await latestRuns(
      userId,
      rules.map((rule) => rule.id),
    )
    cards = rules.map((rule) => ({ rule, run: runs.get(rule.id) ?? null }))
  } catch (error) {
    console.error('[auto-dm] aturan gagal dimuat:', describeError(error))
    return <Notice tone="warning">{await inboxLoadError(error)}</Notice>
  }
  return <AutoDmRules cards={cards} username={username} showPlatform={showPlatform} />
}

/** An account that never connected TikTok hears about it only after choosing the TikTok list. */
async function TikTokNotice({ connection, chosen }: { connection: TikTokConnection | null; chosen: boolean }) {
  const t = await getTranslations('inbox.page')
  if (!connection) {
    return chosen ? (
      <Notice tone="warning">
        {t.rich('connectTikTokDm', { settings: (chunks) => <Link href="/pengaturan#tiktok-dm" className={RECONNECT_LINK}>{chunks}</Link> })}
      </Notice>
    ) : null
  }
  if (connection.status !== 'needs_reconnect') return null
  // A plain <a>: the route redirects off-site to TikTok.
  return (
    <Notice tone="error">
      {t.rich('tiktokDmExpired', {
        name: connection.displayName ?? 'TikTok',
        reconnect: (chunks) => <a href="/api/auth/tiktok-dm/start" className={RECONNECT_LINK}>{chunks}</a>,
      })}
    </Notice>
  )
}

async function CommentsTab({ instagram, ...props }: TabProps & { instagram: Connection | null }) {
  const { userId, accountId, filter, params, brand, now } = props
  let data: CommentsData
  try {
    data = await loadComments(userId, accountId, filter, firstValue(params.post), now)
  } catch (error) {
    console.error('[balasan] komentar gagal dimuat:', describeError(error))
    return <Notice tone="warning">{await inboxLoadError(error)}</Notice>
  }
  return (
    <div className="space-y-4">
      <InstagramNotice instagram={instagram} scope={COMMENTS_SCOPE} />
      <Comments data={data} filter={filter} brand={brand} now={now} />
    </div>
  )
}

async function ThreadsCommentsTab({ threads, ...props }: TabProps & { threads: ThreadsConnection | null }) {
  const { userId, accountId, filter, params, brand, now } = props
  let data: ThreadsCommentsData
  try {
    data = await loadThreadsComments(userId, accountId, filter, firstValue(params.post), now)
  } catch (error) {
    console.error('[balasan] balasan Threads gagal dimuat:', describeError(error))
    return <Notice tone="warning">{await inboxLoadError(error)}</Notice>
  }
  return (
    <div className="space-y-4">
      <ThreadsNotice threads={threads} />
      <ThreadsComments data={data} filter={filter} brand={brand} now={now} />
    </div>
  )
}

async function ThreadsNotice({ threads }: { threads: ThreadsConnection | null }) {
  const t = await getTranslations('inbox.page')
  // A plain <a>: the route redirects off-site to Threads.

  if (!threads) {
    return (
      <Notice tone="warning">
        {t.rich('connectThreads', { settings: (chunks) => <Link href="/pengaturan#threads" className={RECONNECT_LINK}>{chunks}</Link> })}
      </Notice>
    )
  }
  if (threads.status === 'needs_reconnect') {
    return (
      <Notice tone="error">
        {t.rich('threadsExpired', { username: threads.username, reconnect: (chunks) => <a href="/api/auth/threads/start" className={RECONNECT_LINK}>{chunks}</a> })}
      </Notice>
    )
  }
  if (!threads.scopes.includes(THREADS_REPLIES_SCOPE)) {
    return <Notice tone="warning">{t.rich('threadsPermission', { reconnect: (chunks) => <a href="/api/auth/threads/start" className={RECONNECT_LINK}>{chunks}</a> })}</Notice>
  }
  return null
}
