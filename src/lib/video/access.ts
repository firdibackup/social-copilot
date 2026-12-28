import 'server-only'
import { notFound } from 'next/navigation'
import { getAppSettings } from '../app-settings'
import { currentUser, isAdmin, requireAccount, type AccountScope, type SessionUser } from '../auth'
import { db } from '../supabase'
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

/** The same for one known by id only, as in the worker. */
export async function allowsId(access: VideoAccess, userId: string): Promise<boolean> {
  if (access !== 'test') return access === 'all'
  const { data, error } = await db().auth.admin.getUserById(userId)
  if (error) throw new Error(`Supabase Auth: ${error.message}`)
  return allows(access, { id: userId, email: data.user.email ?? '' })
}

/**
 * Whether this user may have a Reels made from a story: a switch of its own, for someone who may use the editor. The
 * worker asks again when it picks the job up, so what was queued before the switch closed is refused too.
 */
export async function canMakeReels(user: SessionUser | string): Promise<boolean> {
  const { videoAccess, reelAccess } = await getAppSettings()
  // Whoever `test` lets in, `all` does too: the narrower of the two decides.
  const access = videoAccess === 'off' ? videoAccess : reelAccess === 'all' ? videoAccess : reelAccess
  return typeof user === 'string' ? allowsId(access, user) : allows(access, user)
}

/** requireAccount() for the video editor. Anyone without access gets a 404. Call it outside any try. */
export async function requireVideo(): Promise<AccountScope> {
  const user = await currentUser()
  if (user && !(await canUseVideo(user))) notFound()
  return requireAccount()
}
