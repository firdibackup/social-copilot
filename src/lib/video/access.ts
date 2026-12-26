import 'server-only'
import { notFound } from 'next/navigation'
import { currentUser, isAdmin, requireAccount, type AccountScope, type SessionUser } from '../auth'

/**
 * Who sees the video editor while it is new: admins and the accounts in VIDEO_TEST_EMAILS (comma separated; '*' opens
 * it to everyone). Every video page, action and route asks here, not only the menu.
 */
export function canUseVideo(user: SessionUser): boolean {
  if (isAdmin(user)) return true
  const allowed = (process.env.VIDEO_TEST_EMAILS ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean)
  return allowed.includes('*') || (user.email !== '' && allowed.includes(user.email.toLowerCase()))
}

/** requireAccount() for the video editor. Anyone without access gets a 404. Call it outside any try. */
export async function requireVideo(): Promise<AccountScope> {
  const user = await currentUser()
  if (user && !canUseVideo(user)) notFound()
  return requireAccount()
}
