/** Public origin for canonical URLs, robots and the sitemap. APP_URL is the production domain (see .env.example). */
export const siteUrl = () => new URL(process.env.APP_URL || 'http://localhost:3000')

/**
 * A Vercel deployment that is not production (staging, previews). It gets robots.txt "Disallow: /" and an
 * X-Robots-Tag noindex header, since a custom alias like carousely-staging.vercel.app has no noindex from Vercel.
 * Off Vercel (local, tests) VERCEL_ENV is unset and nothing changes.
 */
export const isNonProductionDeployment = () => Boolean(process.env.VERCEL_ENV) && process.env.VERCEL_ENV !== 'production'

/** Paths search engines may index. Everything else is the signed-in app, auth or API. */
export const INDEXABLE_PATHS = ['/', '/fitur', '/fitur/ai-carousel-instagram', '/fitur/automasi-instagram', '/harga', '/panduan', '/blog', '/faq', '/kontak', '/tentang', '/privasi', '/syarat', '/refund', '/hapus-data'] as const

/** Private areas kept out of search. /masuk and /daftar stay crawlable so their noindex tag is seen. */
export const PRIVATE_PATHS = [
  '/api/', '/auth/', '/mulai', '/langganan', '/admin', '/buat', '/boost', '/ide', '/video', '/mimo', '/kalender', '/analitik',
  '/aset', '/balasan', '/brand', '/pengaturan',
] as const
