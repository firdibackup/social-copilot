import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { connection } from 'next/server'
import { cache } from 'react'
import { parseAdminEmails } from './admin-options'
import { getCurrentPeriod, type Period } from './billing'
import { getConnectedAccountId } from './connection'
import { env } from './env'
import { describeError } from './errors'
import { isOnboarded } from './onboarding'
import { ADMIN_VIEW_COOKIE, verifyAdminView } from './admin-view-token'
import { sessionClaims } from './session-claims'
import { db } from './supabase'

export interface SessionUser {
  id: string
  email: string
}

/**
 * Supabase Auth with the visitor's session cookies. Only for signing in and out and reading the session:
 * data still goes through db() (service role), filtered by the user's id.
 */
export async function authClient() {
  const store = await cookies()
  return createServerClient(env('NEXT_PUBLIC_SUPABASE_URL'), env('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options)
        } catch {
          // Server Components can't set cookies; proxy.ts has already refreshed the session for them.
        }
      },
    },
  })
}

/** The signed-in user, or null, from the verified token (session-claims.ts), never from the cookie as it is. */
export const signedInUser = cache(async (): Promise<SessionUser | null> => {
  // Checking the token's expiry reads the clock, which Cache Components refuse during a prerender.
  await connection()
  const claims = await sessionClaims(await authClient())
  if (!claims?.sub) return null
  return { id: claims.sub, email: typeof claims.email === 'string' ? claims.email : '' }
})

export const adminView = cache(async () => {
  const token = (await cookies()).get(ADMIN_VIEW_COOKIE)?.value
  if (!token) return null
  const admin = await signedInUser()
  if (!admin || !isAdmin(admin)) return null
  const client = await authClient()
  const [{ data: claims }, { data: live, error }] = await Promise.all([client.auth.getClaims(), client.auth.getUser()])
  if (error || !live.user || live.user.id !== admin.id || !isAdmin({ id: live.user.id, email: live.user.email ?? '' })) return null
  const sessionId = claims?.claims?.session_id
  if (typeof sessionId !== 'string') return null
  const value = verifyAdminView(token, env('SUPABASE_SERVICE_ROLE_KEY'), admin.id, sessionId)
  if (!value) return null
  const { data, error: targetError } = await db().auth.admin.getUserById(value.userId)
  if (targetError || !data.user || data.user.deleted_at) return null
  return { ...value, email: data.user.email ?? '' }
})

export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const view = await adminView()
  if (view) return { id: view.userId, email: view.email }
  return signedInUser()
})

/** The signed-in user's id. Every page and server action that touches data calls this, not only proxy.ts. */
export async function requireUser(): Promise<string> {
  const user = await currentUser()
  if (!user) redirect('/masuk')
  return user.id
}

/** Whether the user is one of ADMIN_EMAILS. Admins need no subscription for the admin pages. */
export const isAdmin = (user: SessionUser) =>
  user.email !== '' && parseAdminEmails(process.env.ADMIN_EMAILS).has(user.email.toLowerCase())

/**
 * The signed-in admin, for every admin page, action and route. Anyone else gets a 404, so the pages don't announce
 * that they exist.
 */
export async function requireAdmin(): Promise<SessionUser> {
  const user = await signedInUser()
  if (!user) redirect('/masuk')
  if (!isAdmin(user)) notFound()
  return user
}

/** The current period of the signed-in user, or null. Cached per request like the session. */
export const currentPeriod = cache(async (userId: string): Promise<Period | null> => getCurrentPeriod(userId))

/**
 * Whether the user finished the onboarding wizard. Cached per request. A database error lets the user through:
 * the wizard only seeds the brand, and the app must not lock everyone out over it.
 */
export const currentOnboarded = cache(async (userId: string): Promise<boolean> =>
  isOnboarded(userId).catch((error: unknown) => {
    console.error('[auth] status onboarding tidak terbaca:', describeError(error))
    return true
  }),
)

/**
 * The signed-in user's id, for the app pages, their actions and the OAuth routes: to the onboarding wizard at /mulai
 * until it is finished or skipped. A user without a paid period is on the free trial: runLogged and reserveDailyUsage
 * decide what it covers, server-side, so pages and history stay open.
 */
export async function requireActiveUser(): Promise<string> {
  const userId = await requireUser()
  if (!(await currentOnboarded(userId))) redirect('/mulai')
  return userId
}

/** The signed-in user and the Instagram account whose data the dashboard shows. */
export interface AccountScope {
  userId: string
  accountId: string
}

/**
 * For the pages that show one account's data (Brand, Buat, Kalender, Aset, Balasan), their actions and routes.
 * Without a connected Instagram account the user goes to Pengaturan to connect one.
 */
export const requireAccount = cache(async (): Promise<AccountScope> => {
  const userId = await requireUser()
  // Both reads in one round trip: every account page waits on this before its own queries.
  const [onboarded, accountId] = await Promise.all([currentOnboarded(userId), getConnectedAccountId(userId)])
  if (!onboarded) redirect('/mulai')
  if (!accountId) redirect('/pengaturan?perlu=instagram')
  return { userId, accountId }
})
