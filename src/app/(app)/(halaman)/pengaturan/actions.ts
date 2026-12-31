'use server'

import { getTranslations } from 'next-intl/server'

import { refresh } from 'next/cache'
import { redirect } from 'next/navigation'
import { archiveAccount, confirmsEmail } from '@/lib/account-deletion'
import { authClient, currentUser, requireAccount, requireUser } from '@/lib/auth'
import { COMPANY } from '@/lib/company'
import { disconnectInstagram as disconnectAccount } from '@/lib/connection'
import { setDensityDefault } from '@/lib/density'
import { isTextDensity } from '@/lib/density-options'
import { describeError } from '@/lib/errors'
import { applyStoryToScheduled, countStoryCandidates, setStoryDefault } from '@/lib/post-stories'
import { deleteThreadsConnection } from '@/lib/threads-connection'
import { disconnectTikTok as disconnectTikTokAccount, disconnectTikTokPosting, tiktokDmLogin } from '@/lib/tiktok-connection'

/**
 * Putuskan needs no subscription: Pengaturan remains reachable when access ends.
 */
async function reportTo(settingsQuery: string, hash: string): Promise<never> {
  redirect(`/pengaturan?${settingsQuery}${hash}`)
}

export async function disconnectInstagram(): Promise<void> {
  const userId = await requireUser()

  // TikTok goes first: disconnecting Instagram deletes its row, and with it the token that revokes the access.
  const outcome = await disconnectTikTokAccount(userId).then(() => disconnectAccount(userId)).then(
    () => 'ig=disconnected',
    (error: unknown) => {
      console.error('[pengaturan] gagal memutus Instagram:', describeError(error))
      return 'ig_error=gagal_putus'
    },
  )
  await reportTo(outcome, '')
}

/** Scheduled Threads versions then fail with a reconnect message until Threads is connected again. */
export async function disconnectThreads(): Promise<void> {
  const userId = await requireUser()

  const outcome = await deleteThreadsConnection(userId).then(
    () => 'th=disconnected',
    (error: unknown) => {
      console.error('[pengaturan] gagal memutus Threads:', describeError(error))
      return 'th_error=gagal_putus'
    },
  )
  await reportTo(outcome, '#threads')
}

/** Scheduled TikTok versions then fail with a reconnect message until TikTok is connected again. */
export async function disconnectTikTok(): Promise<void> {
  const userId = await requireUser()

  const outcome = await disconnectTikTokPosting(userId).then(
    () => 'tt=disconnected',
    (error: unknown) => {
      console.error('[pengaturan] gagal memutus TikTok:', describeError(error))
      return 'tt_error=gagal_putus'
    },
  )
  await reportTo(outcome, '#tiktok')
}

/** TikTok's DMs then stop coming in; the conversations stay. Posting to TikTok has its own login and goes on. */
export async function disconnectTikTokDm(): Promise<void> {
  const userId = await requireUser()

  const outcome = await tiktokDmLogin.disconnect(userId).then(
    () => 'ttdm=disconnected',
    (error: unknown) => {
      console.error('[pengaturan] gagal memutus DM TikTok:', describeError(error))
      return 'ttdm_error=gagal_putus'
    },
  )
  await reportTo(outcome, '#tiktok-dm')
}

/** A message for the owner, or null when it worked. */
type ActionError = string | null

export type StoryDefaultResult = { error: string } | { scheduled: number }

/**
 * Selalu bagikan ke Story: saved as soon as it is switched. Only new posts take it; switched on, it also says how
 * many scheduled posts could take it too.
 */
export async function setStoryDefaultAction(enabled: unknown): Promise<StoryDefaultResult> {
  const t = await getTranslations('settings')

  if (typeof enabled !== 'boolean') return { error: t('actions.invalidRequest') }
  const { userId, accountId } = await requireAccount()
  try {
    await setStoryDefault(userId, accountId, enabled)
    const scheduled = enabled ? await countStoryCandidates(userId, accountId).catch(() => 0) : 0
    return { scheduled }
  } catch (error) {
    console.error('[pengaturan] Story gagal disimpan:', describeError(error))
    return { error: t('actions.couldnTSaveStorySettingsTryAgain') }
  }
}

export type ApplyStoryResult = { error: string } | { applied: number }

/** Terapkan: Story on for the account's scheduled Instagram posts as well. */
export async function applyStoryToScheduledAction(): Promise<ApplyStoryResult> {
  const t = await getTranslations('settings')

  const { userId, accountId } = await requireAccount()
  try {
    const applied = await applyStoryToScheduled(userId, accountId)
    refresh()
    return { applied }
  } catch (error) {
    console.error('[pengaturan] Story gagal diterapkan ke post terjadwal:', describeError(error))
    return { error: t('actions.couldnTApplyThisToScheduledPosts') }
  }
}

/** Kepadatan teks: the density a new post in Buat starts with, saved as soon as it is picked. */
export async function setDensityDefaultAction(density: unknown): Promise<ActionError> {
  const t = await getTranslations('settings')

  if (!isTextDensity(density)) return t('actions.unknownOption')
  const { userId, accountId } = await requireAccount()
  try {
    await setDensityDefault(userId, accountId, density)
    return null
  } catch (error) {
    console.error('[pengaturan] kepadatan teks gagal disimpan:', describeError(error))
    return t('actions.couldnTSaveTextDensityTryAgain')
  }
}

export interface DeleteAccountState {
  error: string | null
}

/**
 * Hapus akun: archived, not deleted (see archiveAccount). Needs no subscription, like Putuskan. The email typed in
 * `confirmEmail` must be the account's, so a slip of the hand can't do it.
 */
export async function deleteAccount(_previous: DeleteAccountState, formData: FormData): Promise<DeleteAccountState> {
  const t = await getTranslations('settings')

  const user = await currentUser()
  if (!user) redirect('/masuk')
  const typed = formData.get('confirmEmail')
  if (typeof typed !== 'string' || !confirmsEmail(typed, user.email)) return { error: t('delete_account.mismatch') }
  try {
    await archiveAccount(user)
  } catch (error) {
    console.error('[pengaturan] akun gagal dihapus:', describeError(error))
    return { error: t('delete_account.failed', { email: COMPANY.email }) }
  }
  // The soft delete already ended the sessions on the server; this clears the cookies of this browser.
  const { error } = await (await authClient()).auth.signOut({ scope: 'local' })
  if (error) console.error('[pengaturan] cookie sesi gagal dihapus setelah hapus akun:', describeError(error))
  redirect('/masuk?akun=dihapus')
}
