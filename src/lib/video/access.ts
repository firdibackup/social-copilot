import 'server-only'
import { isAdminEmail } from '../admin-options'
import { getAppSettings } from '../app-settings'
import type { SessionUser } from '../auth'
import { db } from '../supabase'
import type { VideoAccess } from '../video-access-options'

/**
 * Who may use the video editor, as set in Admin › Pengaturan: nobody (admins neither, so it is really off), admins and
 * the accounts in VIDEO_TEST_EMAILS (comma separated), or everyone. Every video page, action and route asks here, not
 * only the menu. The workers ask here too, and a worker that loads anything of Next's navigation doesn't start: keep it
 * out of this file (`src/worker/start.test.ts`).
 */
export async function canUseVideo(user: SessionUser): Promise<boolean> {
  return allows((await getAppSettings()).videoAccess, user)
}

/** What a switch set to `access` says to this user. */
export function allows(access: VideoAccess, user: SessionUser): boolean {
  if (access !== 'test') return access === 'all'
  if (isAdminEmail(user.email)) return true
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

/** Of two switches the one that lets fewer in: whoever `test` lets in, `all` does too. */
export const narrower = (editor: VideoAccess, own: VideoAccess): VideoAccess => editor === 'off' || own === 'all' ? editor : own

/**
 * Whether this user may have a Reels made from a story: a switch of its own, for someone who may use the editor. The
 * worker asks again when it picks the job up, so what was queued before the switch closed is refused too.
 */
export async function canMakeReels(user: SessionUser | string): Promise<boolean> {
  const { videoAccess, reelAccess } = await getAppSettings()
  const access = narrower(videoAccess, reelAccess)
  return typeof user === 'string' ? allowsId(access, user) : allows(access, user)
}

/**
 * Whether this user may see what is popular on TikTok and make a Reels from it. Never wider than admins and test
 * accounts, whatever the switches for Reels say: other people's films aren't free to use, so opening this to customers
 * needs a new decision from the owner.
 */
export async function mayUseTikTok(user: SessionUser | string): Promise<boolean> {
  return (typeof user === 'string' ? await allowsId('test', user) : allows('test', user)) && canMakeReels(user)
}
