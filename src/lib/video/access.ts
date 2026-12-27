import 'server-only'
import { notFound } from 'next/navigation'
import { getAppSettings } from '../app-settings'
import { currentUser, isAdmin, requireAccount, type AccountScope, type SessionUser } from '../auth'
import type { VideoAccess } from '../video-access-options'

/**
 * Who may use the video editor, as set in Admin › Pengaturan: nobody (admins neither, so it is really off), admins and
 * the accounts in VIDEO_TEST_EMAILS (comma separated), or everyone. Every video page, action and route asks here, not
 * only the menu.
 */
export async function canUseVideo(user: SessionUser): Promise<boolean> {
  return allows((await getAppSettings()).videoAccess, user)
}

/** What a switch set to `access` says to this user. */
export function allows(access: VideoAccess, user: SessionUser): boolean {
  if (access !== 'test') return access === 'all'
  if (isAdmin(user)) return true
  const allowed = (process.env.VIDEO_TEST_EMAILS ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean)
  return user.email !== '' && allowed.includes(user.email.toLowerCase())
}

/** requireAccount() for the video editor. Anyone without access gets a 404. Call it outside any try. */
export async function requireVideo(): Promise<AccountScope> {
  const user = await currentUser()
  if (user && !(await canUseVideo(user))) notFound()
  return requireAccount()
}
