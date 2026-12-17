import { createHmac, timingSafeEqual } from 'node:crypto'

export const ADMIN_VIEW_COOKIE = 'admin-view'
export const ADMIN_VIEW_SECONDS = 15 * 60
export interface AdminViewToken { adminId: string; sessionId: string; userId: string; expiresAt: number }

export function signAdminView(value: AdminViewToken, secret: string): string {
  const body = Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`
}

export function verifyAdminView(token: string, secret: string, adminId: string, sessionId: string): AdminViewToken | null {
  try {
    const [body, signature, extra] = token.split('.')
    if (!body || !signature || extra) return null
    const expected = createHmac('sha256', secret).update(body).digest()
    const actual = Buffer.from(signature, 'base64url')
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null
    const value = JSON.parse(Buffer.from(body, 'base64url').toString()) as AdminViewToken
    return value.adminId === adminId && value.sessionId === sessionId && typeof value.userId === 'string'
      && typeof value.expiresAt === 'number' && value.expiresAt > Date.now() ? value : null
  } catch { return null }
}
