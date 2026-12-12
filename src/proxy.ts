import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { parseAdminEmails } from './lib/admin-options'
import { PRIVATE_PATHS } from './lib/site'

/** Meta's DM webhook and Mayar's payment webhook: they send no cookies, so they skip the session round trip. */
const WEBHOOKS = new Set(['/api/webhooks/instagram', '/api/webhooks/mayar'])
/** Crawler files: public, and never worth a session round trip. */
const SEO_FILES = new Set(['/robots.txt', '/sitemap.xml', '/manifest.webmanifest'])
/** Pages reachable without a session: sign in and up, and the legal pages (Meta links to the privacy one). */
const PUBLIC_PATHS = new Set(['/masuk', '/daftar', '/fitur', '/harga', '/faq', '/kontak', '/privasi', '/syarat', '/refund', '/hapus-data', '/auth/callback'])
/** Signed-in users who open these go to the app instead. */
const AUTH_PAGES = new Set(['/masuk', '/daftar'])
/** No route lives here, so a rewrite to it renders the app's ordinary 404 with a real 404 status. */
const NOT_FOUND_PATH = '/_tidak-ditemukan'

/** Panduan, the public help center: every article is readable before signing up. */
const isGuidePath = (pathname: string) => pathname === '/panduan' || pathname.startsWith('/panduan/')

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
  const { pathname, search, searchParams } = request.nextUrl
  // The Meta app's redirect URI is the bare domain, so Instagram returns to `/`.
  // Handle OAuth before serving the public landing page.
  if (pathname === '/' && (searchParams.has('code') || searchParams.has('error'))) {
    return NextResponse.rewrite(new URL(`/api/auth/instagram/callback${search}`, request.url))
  }
  // The marketing page and the help center need no session or auth-server round trip.
  if (pathname === '/' || isGuidePath(pathname) || WEBHOOKS.has(pathname) || SEO_FILES.has(pathname)) return NextResponse.next()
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
  const { data } = await supabase.auth.getClaims()
  const signedIn = Boolean(data?.claims?.sub)
  const email = typeof data?.claims?.email === 'string' ? data.claims.email.toLowerCase() : ''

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
