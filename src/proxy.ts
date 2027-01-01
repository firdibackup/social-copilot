import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { LOCALE_COOKIE } from './i18n/locale-config'
import { parseAdminEmails } from './lib/admin-options'
import { ATTRIBUTION_COOKIE, ATTRIBUTION_MAX_AGE, nextAttribution, parseAttribution, readUtm, serializeAttribution } from './lib/attribution'
import { blogRoute } from './lib/blog-redirects'
import { sessionClaims } from './lib/session-claims'
import { PRIVATE_PATHS } from './lib/site'

/** Meta's DM webhook and Mayar's payment webhook: they send no cookies, so they skip the session round trip. */
const WEBHOOKS = new Set(['/api/webhooks/instagram', '/api/webhooks/mayar'])
/** The blog's sign-up button counter: anonymous visitors send it, so it skips the session round trip too. */
const BEACONS = new Set(['/api/blog/cta'])
/** Crawler files: public, and never worth a session round trip. */
const SEO_FILES = new Set(['/robots.txt', '/sitemap.xml', '/manifest.webmanifest'])
/** The files in `public/` that prove to TikTok the site is ours (app and sandbox). Without them photo posts stop. */
const TIKTOK_PROOF = /^\/tiktok\w+\.txt$/
/** Pages reachable without a session: sign in and up, and the legal pages (Meta links to the privacy one). */
const PUBLIC_PATHS = new Set(['/masuk', '/daftar', '/fitur', '/fitur/ai-carousel-instagram', '/fitur/automasi-instagram', '/harga', '/faq', '/kontak', '/tentang', '/privasi', '/syarat', '/refund', '/hapus-data', '/auth/callback'])
/** Signed-in users who open these go to the app instead. */
const AUTH_PAGES = new Set(['/masuk', '/daftar'])
/** No route lives here, so a rewrite to it renders the app's ordinary 404 with a real 404 status. */
const NOT_FOUND_PATH = '/_tidak-ditemukan'

/** Panduan, the public help center: every article is readable before signing up. */
const isGuidePath = (pathname: string) => pathname === '/panduan' || pathname.startsWith('/panduan/')

/** The public blog: no session, and always Indonesian (SPEC.md §3: one language, no hreflang). */
const isBlogPath = (pathname: string) => pathname === '/blog' || pathname.startsWith('/blog/')

const isAdminPath = (pathname: string) => pathname === '/admin' || pathname.startsWith('/admin/')

/** The signed-in app, auth and API (the paths kept out of search): a visitor without a session signs in first. */
export const isAppPath = (pathname: string) =>
  PRIVATE_PATHS.some((prefix) => (prefix.endsWith('/') ? pathname.startsWith(prefix) : pathname === prefix || pathname.startsWith(`${prefix}/`)))

/**
 * Refreshes the Supabase session on every request and sends visitors without one to /masuk. Pages and server
 * actions still check the session themselves (requireUser, requireActiveUser); this only keeps the redirects in
 * one place.
 */
export async function proxy(request: NextRequest) {
  return attribute(request, await route(request))
}

async function route(request: NextRequest): Promise<NextResponse> {
  const { pathname, search, searchParams } = request.nextUrl
  // Keep a support visit read-only, including OAuth callbacks and Server Actions.
  if (request.cookies.has('admin-view') && pathname !== '/api/admin/view' &&
      (!['GET', 'HEAD'].includes(request.method) || pathname.startsWith('/api/auth/') || pathname === '/auth/callback' ||
       (pathname === '/' && (searchParams.has('code') || searchParams.has('error'))))) {
    return new NextResponse('Mode lihat pengguna hanya-baca. Kembali ke admin untuk melakukan perubahan.', { status: 403 })
  }
  // The Meta app's redirect URI is the bare domain, so Instagram returns to `/`.
  // Handle OAuth before serving the public landing page.
  if (pathname === '/' && (searchParams.has('code') || searchParams.has('error'))) {
    return NextResponse.rewrite(new URL(`/api/auth/instagram/callback${search}`, request.url))
  }
  // The marketing page and the help center need no session or auth-server round trip.
  if (pathname === '/' || isGuidePath(pathname) || WEBHOOKS.has(pathname) || BEACONS.has(pathname) || SEO_FILES.has(pathname) || TIKTOK_PROOF.test(pathname)) return NextResponse.next()
  if (isBlogPath(pathname)) return blogResponse(request, pathname)
  // Any other path has no page: a real 404 rather than the sign-in page, which search engines read as a soft 404.
  if (!PUBLIC_PATHS.has(pathname) && !isAppPath(pathname)) return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url))

  // The response that carries refreshed session cookies. setAll replaces it, so only the last one is returned.
  let response = NextResponse.next({ request })
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list, headers) => {
          for (const { name, value } of list) request.cookies.set(name, value)
          response = NextResponse.next({ request })
          for (const { name, value, options } of list) response.cookies.set(name, value, options)
          for (const [key, value] of Object.entries(headers)) response.headers.set(key, value)
        },
      },
    },
  )
  // The sign-in pages ask the auth server afresh: a page that found the session ended sends the visitor here, and a
  // remembered yes would send them straight back.
  const claims = AUTH_PAGES.has(pathname) ? (await supabase.auth.getClaims()).data?.claims : await sessionClaims(supabase)
  const signedIn = Boolean(claims?.sub)
  const email = typeof claims?.email === 'string' ? claims.email.toLowerCase() : ''

  // requireAdmin() runs inside Suspense, after the 200 is sent; answering here makes the admin pages a real 404
  // for everyone else, exactly like a path that doesn't exist.
  if (signedIn && isAdminPath(pathname) && !(email && parseAdminEmails(process.env.ADMIN_EMAILS).has(email))) {
    return withCookies(response, NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url)))
  }

  if (signedIn && AUTH_PAGES.has(pathname)) return redirectWithCookies(response, new URL('/kalender', request.url))
  if (!signedIn && !PUBLIC_PATHS.has(pathname)) {
    const login = new URL('/masuk', request.url)
    login.searchParams.set('next', `${pathname}${search}`)
    return redirectWithCookies(response, login)
  }
  return response
}

/**
 * A blog page, answered by status first (blog-redirects.ts): 301 for an old slug or a replaced archived post, 410
 * for one removed, a real 404 for drafts, scheduled posts and unknown paths. The rest renders in Indonesian whatever
 * the visitor's language cookie, which the response leaves untouched.
 */
async function blogResponse(request: NextRequest, pathname: string): Promise<NextResponse> {
  const route = await blogRoute(pathname)
  if (route.status === 301) return NextResponse.redirect(new URL(route.to, request.url), 301)
  if (route.status === 404) return NextResponse.rewrite(new URL(NOT_FOUND_PATH, request.url))
  if (route.status === 410) {
    return new NextResponse(
      '<!doctype html><html lang="id"><meta charset="utf-8"><meta name="robots" content="noindex"><title>Artikel tidak tersedia · Carousely</title><body style="font-family:system-ui,sans-serif;max-width:560px;margin:15vh auto;padding:0 24px;line-height:1.6"><h1>Artikel ini sudah tidak tersedia</h1><p>Artikel ini sudah dihapus dari Blog Carousely.</p><p><a href="/blog">Lihat artikel lain di Blog</a></p></body></html>',
      { status: 410, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    )
  }
  request.cookies.set(LOCALE_COOKIE, 'id')
  return NextResponse.next({ request })
}

/**
 * Keeps the sign-up attribution cookie (attribution.ts) on page views of the public pages a visitor can land on:
 * set on the first one, its source replaced by a later link's `ref`. Prefetches and client navigations don't count.
 */
function attribute(request: NextRequest, response: NextResponse): NextResponse {
  const { pathname, searchParams, hostname, protocol } = request.nextUrl
  const landing = pathname === '/' || isGuidePath(pathname) || isBlogPath(pathname) || (PUBLIC_PATHS.has(pathname) && pathname !== '/auth/callback')
  if (!landing || request.method !== 'GET' || request.headers.has('rsc') || request.headers.has('next-router-prefetch')) return response
  const current = parseAttribution(request.cookies.get(ATTRIBUTION_COOKIE)?.value)
  const next = nextAttribution(current, { ref: searchParams.get('ref'), utm: readUtm(searchParams), pathname, referer: request.headers.get('referer'), host: request.headers.get('host')?.split(':')[0] ?? hostname })
  if (next) {
    response.cookies.set(ATTRIBUTION_COOKIE, serializeAttribution(next), { maxAge: ATTRIBUTION_MAX_AGE, httpOnly: true, sameSite: 'lax', secure: protocol === 'https:', path: '/' })
  }
  return response
}

/** A redirect that keeps whatever setAll wrote, e.g. the cleared cookies of a session that could not be refreshed. */
function redirectWithCookies(from: NextResponse, url: URL): NextResponse {
  return withCookies(from, NextResponse.redirect(url))
}

function withCookies(from: NextResponse, to: NextResponse): NextResponse {
  for (const cookie of from.cookies.getAll()) to.cookies.set(cookie)
  return to
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webm|mp4)$).*)'],
}
