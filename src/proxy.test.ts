import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { config, isAppPath, proxy } from './proxy'

const session = vi.hoisted(() => ({ userId: null as string | null, email: 'pengguna@example.com' }))
const blogRoutes = vi.hoisted(() => new Map<string, { status: 301; to: string } | { status: 404 } | { status: 410 }>())

vi.mock('./lib/blog-redirects', () => ({ blogRoute: async (path: string) => blogRoutes.get(path) ?? { status: 200 } }))

vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: session.userId ? { access_token: `${session.userId} ${session.email}` } : null } }),
      getClaims: async () => ({
        data: session.userId ? { claims: { sub: session.userId, email: session.email } } : null,
        error: null,
      }),
    },
  }),
}))

const ORIGIN = 'https://social-copilot.ngrok-free.app'
const visit = (path: string) => proxy(new NextRequest(`${ORIGIN}${path}`))

beforeEach(() => {
  blogRoutes.clear()
  session.userId = null
  session.email = 'pengguna@example.com'
  vi.stubEnv('ADMIN_EMAILS', 'Owner@Example.com')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('proxy', () => {
  it('blocks writes and OAuth while viewing a user, but allows the return control', async () => {
    session.userId = 'admin'
    session.email = 'owner@example.com'
    const headers = { cookie: 'admin-view=signed-token' }
    for (const [path, method] of [['/kalender', 'POST'], ['/api/generation/cancel', 'POST'], ['/api/auth/instagram/start', 'GET'], ['/auth/callback?code=x', 'GET']]) {
      expect((await proxy(new NextRequest(`${ORIGIN}${path}`, { method, headers }))).status).toBe(403)
    }
    expect((await proxy(new NextRequest(`${ORIGIN}/api/admin/view`, { method: 'POST', headers }))).status).toBe(200)
    expect((await proxy(new NextRequest(`${ORIGIN}/kalender`, { headers }))).status).toBe(200)
  })
  it('serves the public landing page with or without a session', async () => {
    for (const userId of [null, 'user-1']) {
      session.userId = userId
      const response = await visit('/')
      expect(response.headers.get('location')).toBeNull()
      expect(response.headers.get('x-middleware-next')).toBe('1')
    }
  })

  it('rewrites the OAuth return on the bare domain to the callback route', async () => {
    const response = await visit('/?code=abc&state=xyz')
    expect(response.headers.get('x-middleware-rewrite')).toBe(`${ORIGIN}/api/auth/instagram/callback?code=abc&state=xyz`)
  })

  it('rewrites a denied OAuth return too', async () => {
    const response = await visit('/?error=access_denied&state=xyz')
    expect(response.headers.get('x-middleware-rewrite')).toBe(`${ORIGIN}/api/auth/instagram/callback?error=access_denied&state=xyz`)
  })

  it('sends visitors without a session to sign in, remembering where they were going', async () => {
    const response = await visit('/kalender?tampilan=daftar')
    expect(response.status).toBe(307)
    expect(response.headers.get('location')).toBe(`${ORIGIN}/masuk?next=%2Fkalender%3Ftampilan%3Ddaftar`)
  })

  it('lets visitors without a session reach sign in, the legal pages and the webhook', async () => {
    for (const path of ['/masuk', '/daftar', '/privasi', '/syarat', '/refund', '/hapus-data', '/auth/callback?code=google-code', '/api/webhooks/instagram', '/robots.txt', '/sitemap.xml', '/tiktokX74rWRk8WYh95T4ouzgRYMR3QYtpogji.txt']) {
      const response = await visit(path)
      expect(response.headers.get('location'), path).toBeNull()
      expect(response.headers.get('x-middleware-next'), path).toBe('1')
    }
  })

  it('lets a signed-in user through and sends them past the sign-in pages', async () => {
    session.userId = 'user-1'
    expect((await visit('/kalender')).headers.get('x-middleware-next')).toBe('1')
    expect((await visit('/masuk')).headers.get('location')).toBe(`${ORIGIN}/kalender`)
  })

  it('answers the admin pages with the not-found route for anyone but an admin', async () => {
    session.userId = 'user-1'
    for (const path of ['/admin', '/admin/pengguna?id=x', '/admin/pengaturan', '/admin/pengetahuan?tab=kasus&id=baru']) {
      expect((await visit(path)).headers.get('x-middleware-rewrite'), path).toBe(`${ORIGIN}/_tidak-ditemukan`)
    }
    // Not an admin page: no app route at all, so the plain 404 for everyone.
    expect(isAppPath('/administrasi')).toBe(false)

    vi.stubEnv('ADMIN_EMAILS', '')
    session.email = ''
    expect((await visit('/admin')).headers.get('x-middleware-rewrite')).toBe(`${ORIGIN}/_tidak-ditemukan`)
  })

  it('lets an admin reach the admin pages, whatever the case of the email', async () => {
    session.userId = 'admin-1'
    session.email = 'owner@example.com'
    const response = await visit('/admin/pengguna')
    expect(response.headers.get('x-middleware-rewrite')).toBeNull()
    expect(response.headers.get('x-middleware-next')).toBe('1')
  })

  it('still sends visitors without a session from the admin pages to sign in', async () => {
    expect((await visit('/admin')).headers.get('location')).toBe(`${ORIGIN}/masuk?next=%2Fadmin`)
  })

  it('answers a path no page serves with a real 404, not the sign-in page', async () => {
    for (const path of ['/tidak-ada-xyz', '/blogku', '/fiturku', '/fitur/tidak-ada', '/mulai-gratis', '/api', '/kalenderku']) {
      const response = await visit(path)
      expect(response.headers.get('location'), path).toBeNull()
      expect(response.headers.get('x-middleware-rewrite'), path).toBe(`${ORIGIN}/_tidak-ditemukan`)
    }
    expect((await visit('/manifest.webmanifest')).headers.get('x-middleware-next')).toBe('1')
  })

  it('still sends a visitor without a session to sign in from every app route', async () => {
    // Every page and API route on disk, minus the public ones: none may fall into the 404 above.
    const routes = (dir: string, path: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (!entry.isDirectory()) return /^(page|route)\.tsx?$/.test(entry.name) ? [path || '/'] : []
      const segment = /^\(.*\)$/.test(entry.name) ? '' : `/${entry.name}`
      return routes(join(dir, entry.name), path + segment)
    })
    const app = routes(join(__dirname, 'app'), '').filter((path) => path !== '/' && !path.startsWith('/panduan') && !path.startsWith('/blog')
      && !['/masuk', '/daftar', '/fitur', '/fitur/ai-carousel-instagram', '/fitur/automasi-instagram', '/harga', '/faq', '/kontak', '/tentang', '/privasi', '/syarat', '/refund', '/hapus-data', '/auth/callback', '/api/webhooks/instagram', '/api/webhooks/mayar', '/api/blog/cta'].includes(path))
    expect(app).toEqual(expect.arrayContaining(['/kalender', '/buat', '/mimo', '/langganan', '/mulai', '/admin/pengguna', '/api/sigap/chat']))
    for (const path of app) {
      expect(isAppPath(path), path).toBe(true)
      expect((await visit(path)).headers.get('location'), path).toBe(`${ORIGIN}/masuk?next=${encodeURIComponent(path)}`)
    }
  })

  it('serves the blog without a session, always in Indonesian, leaving the visitor\'s language cookie alone', async () => {
    for (const path of ['/blog', '/blog/cara-membuat-carousel-instagram', '/blog/kategori/carousel-instagram', '/blog/halaman/2', '/blog/rss.xml']) {
      const request = new NextRequest(`${ORIGIN}${path}`, { headers: { cookie: 'locale=en' } })
      const response = await proxy(request)
      expect(response.headers.get('location'), path).toBeNull()
      expect(response.headers.get('x-middleware-next'), path).toBe('1')
      expect(request.cookies.get('locale')?.value, path).toBe('id')
      expect(response.cookies.get('locale'), path).toBeUndefined()
    }
  })

  it('answers an old slug with one 301, an archived article with 410 and a draft with a real 404', async () => {
    blogRoutes.set('/blog/slug-lama', { status: 301, to: '/blog/slug-baru' })
    blogRoutes.set('/blog/diarsipkan', { status: 410 })
    blogRoutes.set('/blog/masih-draf', { status: 404 })
    const moved = await visit('/blog/slug-lama')
    expect(moved.status).toBe(301)
    expect(moved.headers.get('location')).toBe(`${ORIGIN}/blog/slug-baru`)
    const gone = await visit('/blog/diarsipkan')
    expect(gone.status).toBe(410)
    expect(await gone.text()).toContain('sudah tidak tersedia')
    expect((await visit('/blog/masih-draf')).headers.get('x-middleware-rewrite')).toBe(`${ORIGIN}/_tidak-ditemukan`)
  })

  it('keeps where a visitor came from: first landing page and referrer, then the ref of the button that sent them to sign up', async () => {
    const landing = await proxy(new NextRequest(`${ORIGIN}/blog/cara-membuat-carousel`, { headers: { referer: 'https://www.google.com/search?q=carousel' } }))
    const first = landing.cookies.get('cr_src')
    expect(JSON.parse(first!.value)).toEqual({ s: '', p: '/blog/cara-membuat-carousel', r: 'www.google.com' })
    expect(first).toMatchObject({ httpOnly: true, sameSite: 'lax', secure: true, maxAge: 2592000 })

    const signup = await proxy(new NextRequest(`${ORIGIN}/daftar?ref=blog-cara-membuat-carousel`, { headers: { cookie: `cr_src=${encodeURIComponent(first!.value)}` } }))
    expect(JSON.parse(signup.cookies.get('cr_src')!.value)).toEqual({ s: 'blog-cara-membuat-carousel', p: '/blog/cara-membuat-carousel', r: 'www.google.com' })

    // An ad link's UTM tags are kept for the sign-up.
    const ad = await proxy(new NextRequest(`${ORIGIN}/harga?utm_source=facebook&utm_medium=paid_social&utm_campaign=promo-des&utm_content=video-1&fbclid=abc`))
    expect(JSON.parse(ad.cookies.get('cr_src')!.value)).toEqual({ s: '', p: '/harga', r: '', us: 'facebook', um: 'paid_social', uc: 'promo-des', ux: 'video-1' })

    // Prefetches, app pages and the counter itself leave it alone; the counter needs no session.
    expect((await proxy(new NextRequest(`${ORIGIN}/fitur`, { headers: { 'next-router-prefetch': '1' } }))).cookies.get('cr_src')).toBeUndefined()
    expect((await visit('/kalender')).cookies.get('cr_src')).toBeUndefined()
    const beacon = await proxy(new NextRequest(`${ORIGIN}/api/blog/cta`, { method: 'POST', body: 'slug' }))
    expect(beacon.headers.get('x-middleware-next')).toBe('1')
    expect(beacon.cookies.get('cr_src')).toBeUndefined()
  })

  it('never runs for static images or the tour videos, so they load without a session round trip', () => {
    // Next anchors the matcher source at both ends.
    const runs = (path: string) => config.matcher.some((source) => new RegExp(`^${source}$`).test(path))
    for (const path of ['/panduan/tur-brand/pembuka.webp', '/panduan-anim/brand-label.webm', '/panduan-anim/brand-label-en.mp4']) {
      expect(runs(path), path).toBe(false)
    }
    expect(runs('/kalender')).toBe(true)
  })
})
