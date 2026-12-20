import { cookies } from 'next/headers'
import { authClient, isAdmin, requireAdmin } from '@/lib/auth'
import { ADMIN_VIEW_COOKIE, ADMIN_VIEW_SECONDS, signAdminView } from '@/lib/admin-view-token'
import { db, unwrap } from '@/lib/supabase'
import { env } from '@/lib/env'
import { isUuid } from '@/lib/params'
import { isSameOrigin } from '@/lib/same-origin'

/** Relative, so the browser stays on the host it asked for. */
const seeOther = (path: string) => new Response(null, { status: 303, headers: { Location: path } })

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return new Response('Forbidden', { status: 403 })
  const admin = await requireAdmin()
  const form = await request.formData()
  const store = await cookies()
  if (form.get('intent') === 'stop') {
    store.delete(ADMIN_VIEW_COOKIE)
    return seeOther('/admin/pengguna')
  }
  const userId = form.get('userId')
  if (!isUuid(userId) || userId === admin.id) return new Response('Invalid user', { status: 400 })
  const client = await authClient()
  const [{ data: claims }, { data: live, error }, { data: target, error: targetError }] = await Promise.all([
    client.auth.getClaims(), client.auth.getUser(), db().auth.admin.getUserById(userId),
  ])
  const sessionId = claims?.claims?.session_id
  if (error || !live.user || live.user.id !== admin.id || !isAdmin({ id: live.user.id, email: live.user.email ?? '' }) || typeof sessionId !== 'string') return new Response('Unauthorized', { status: 401 })
  if (targetError || !target.user || target.user.deleted_at) return new Response('User not found', { status: 404 })
  const expiresAt = Date.now() + ADMIN_VIEW_SECONDS * 1000
  unwrap(await db().from('admin_log').insert({ admin_id: admin.id, target_user_id: userId,
    target_email: target.user.email ?? null, action: 'view_user', detail: { expiresAt, readOnly: true } }))
  store.set(ADMIN_VIEW_COOKIE, signAdminView({ adminId: admin.id, sessionId, userId, expiresAt }, env('SUPABASE_SERVICE_ROLE_KEY')),
    { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/' })
  return seeOther('/kalender')
}
