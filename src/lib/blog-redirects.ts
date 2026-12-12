/**
 * The status of every blog URL, decided by proxy.ts before any page renders (SPEC.md §1). With Cache Components a
 * page's static shell is already sent when it calls notFound(), so a page alone can't answer 404, nor 410 at all:
 *  - a live article, a category with a live article, a list page in range: render;
 *  - an earlier slug of a live post: one 301 to its current URL; an archived post: 301 to its replacement, or 410;
 *  - anything else (draft, scheduled, unknown, empty category): a real 404.
 * The tables are small; they are read at most once a minute per server instance, and again on a miss after a few
 * seconds so a post published a moment ago is found at once.
 */

export type BlogRoute = { status: 200 } | { status: 301; to: string } | { status: 404 } | { status: 410 }

interface PostRef {
  slug: string
  status: string
  published_at: string | null
  archive_redirect: string | null
}

export interface BlogIndex {
  live: Set<string>
  categories: Set<string>
  pages: number
  redirects: Map<string, { status: 301; to: string } | { status: 410 }>
}

const TTL_MS = 60_000
const MISS_REFRESH_MS = 5_000
const PAGE_SIZE = 12
let cached: { at: number; index: BlogIndex } | null = null
let failedAt = 0

const isLive = (post: Pick<PostRef, 'status' | 'published_at'>, now: number) =>
  post.status === 'published' && !!post.published_at && new Date(post.published_at).getTime() <= now

/** The answer for an archived post, or for an old slug of `post`; null when that slug has nothing to say. */
export function redirectFor(post: PostRef, now = Date.now()): { status: 301; to: string } | { status: 410 } | null {
  if (post.status === 'archived') return post.archive_redirect ? { status: 301, to: post.archive_redirect } : { status: 410 }
  return isLive(post, now) ? { status: 301, to: `/blog/${post.slug}` } : null
}

export function buildIndex(
  posts: (PostRef & { category_id: string | null })[],
  history: { slug: string; blog_posts: PostRef | null }[],
  categories: { id: string; slug: string }[],
  now = Date.now(),
): BlogIndex {
  const live = posts.filter((post) => isLive(post, now))
  const redirects: BlogIndex['redirects'] = new Map()
  for (const row of history) {
    const answer = row.blog_posts ? redirectFor(row.blog_posts, now) : null
    if (answer) redirects.set(row.slug, answer)
  }
  for (const post of posts) {
    if (post.status === 'archived') redirects.set(post.slug, redirectFor(post, now)!)
  }
  const used = new Set(live.map((post) => post.category_id))
  return {
    live: new Set(live.map((post) => post.slug)),
    categories: new Set(categories.filter((category) => used.has(category.id)).map((category) => category.slug)),
    pages: Math.max(1, Math.ceil(live.length / PAGE_SIZE)),
    redirects,
  }
}

/** What a blog path answers with, from the index. */
export function routeFor(pathname: string, index: BlogIndex): BlogRoute {
  if (pathname === '/blog' || pathname === '/blog/rss.xml') return { status: 200 }
  const page = /^\/blog\/halaman\/([1-9]\d{0,3})$/.exec(pathname)
  if (page) return Number(page[1]) <= index.pages ? { status: 200 } : { status: 404 }
  const category = /^\/blog\/kategori\/([a-z0-9-]{1,60})$/.exec(pathname)
  if (category) return index.categories.has(category[1]) ? { status: 200 } : { status: 404 }
  const article = /^\/blog\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(pathname)
  if (!article) return { status: 404 }
  if (index.live.has(article[1])) return { status: 200 }
  return index.redirects.get(article[1]) ?? { status: 404 }
}

async function rest<T>(path: string): Promise<T> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
  const response = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(3000),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`blog index: ${response.status}`)
  return (await response.json()) as T
}

async function loadIndex(): Promise<BlogIndex> {
  const [posts, history, categories] = await Promise.all([
    rest<(PostRef & { category_id: string | null })[]>('blog_posts?select=slug,status,published_at,archive_redirect,category_id&status=in.(published,archived)'),
    rest<{ slug: string; blog_posts: PostRef | null }[]>('blog_slug_history?select=slug,blog_posts(slug,status,published_at,archive_redirect)'),
    rest<{ id: string; slug: string }[]>('blog_categories?select=id,slug'),
  ])
  return buildIndex(posts, history, categories)
}

/**
 * The answer for a blog path. When the tables can't be read the page renders (it still shows its own not-found
 * view for a missing post), and the read is retried a few seconds later.
 */
export async function blogRoute(pathname: string): Promise<BlogRoute> {
  const age = cached ? Date.now() - cached.at : Infinity
  if (age > TTL_MS && Date.now() - failedAt > MISS_REFRESH_MS) await refresh()
  if (!cached) return { status: 200 }
  let route = routeFor(pathname, cached.index)
  if (route.status === 404 && Date.now() - cached.at > MISS_REFRESH_MS) {
    await refresh()
    route = routeFor(pathname, cached.index)
  }
  return route
}

async function refresh(): Promise<void> {
  try {
    cached = { at: Date.now(), index: await loadIndex() }
  } catch (error) {
    failedAt = Date.now()
    console.error('[blog] indeks blog gagal dibaca:', error instanceof Error ? error.message : error)
    // Keep serving the last index (or none); try again in a few seconds.
    cached = cached ? { at: Date.now() - TTL_MS + MISS_REFRESH_MS, index: cached.index } : null
  }
}
