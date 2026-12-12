import 'server-only'
import { cacheLife, cacheTag } from 'next/cache'
import {
  parsePostInput, postStatus, publishBlockers, MAX_CONTENT_BYTES, type BlogCover, type BlogPostInput, type Check, type OtherPost, type PostStatus,
} from './blog-options'
import { analyzeDoc, isSlug, readingMinutes, slugify, uniqueSlug, type DocNode, type RenderOptions } from './blog-render'
import { db, unwrap } from './supabase'

/** Every cached blog read carries this tag; each admin write expires it (updateTag / revalidateTag). */
export const BLOG_TAG = 'blog'
export const BLOG_BUCKET = 'blog'
/** Versions kept per post (SPEC.md §7 asks for at least 10). */
const VERSIONS_KEPT = 20
/** Autosave runs every few seconds; a version is kept at most this often unless asked for. */
const VERSION_EVERY_MS = 2 * 60 * 1000
export const PAGE_SIZE = 12

/** An error the admin can act on; its message is shown as it is. */
export class BlogError extends Error {
  override name = 'BlogError'
}

export const renderOptions = (): RenderOptions => ({ storageOrigin: process.env.NEXT_PUBLIC_SUPABASE_URL })

/** Whether a URL is a file in the public blog bucket of this project. */
export function isBlogImage(src: string): boolean {
  const origin = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!origin) return false
  try {
    const url = new URL(src)
    return url.origin === new URL(origin).origin && url.pathname.startsWith(`/storage/v1/object/public/${BLOG_BUCKET}/`)
  } catch {
    return false
  }
}

export interface BlogCategory {
  id: string
  slug: string
  name: string
  description: string
}

interface PostRow {
  id: string
  slug: string
  title: string
  seo_title: string
  meta_description: string
  excerpt: string
  focus_keyword: string
  keywords: string[]
  content: DocNode
  cover: BlogCover | null
  category_id: string | null
  tags: string[]
  status: string
  published_at: string | null
  content_updated_at: string | null
  noindex: boolean
  canonical_url: string | null
  archive_redirect: string | null
  created_at: string
  updated_at: string
}

/** What the public pages and the admin list show of a post. */
export interface PostSummary {
  id: string
  slug: string
  title: string
  excerpt: string
  cover: BlogCover | null
  categoryId: string | null
  tags: string[]
  status: PostStatus
  publishedAt: Date | null
  modifiedAt: Date | null
  updatedAt: Date
  noindex: boolean
  focusKeyword: string
  seoTitle: string
  metaDescription: string
  /** Reading time, on the public list only (livePosts reads the content for it). */
  minutes?: number
}

export interface BlogPost extends PostSummary, BlogPostInput {
  archiveRedirect: string | null
  createdAt: Date
}

const SUMMARY_COLUMNS = 'id, slug, title, excerpt, cover, category_id, tags, status, published_at, content_updated_at, updated_at, noindex, focus_keyword, seo_title, meta_description'
const date = (value: string | null) => (value ? new Date(value) : null)

function toSummary(row: Pick<PostRow, 'id' | 'slug' | 'title' | 'excerpt' | 'cover' | 'category_id' | 'tags' | 'status' | 'published_at' | 'content_updated_at' | 'updated_at' | 'noindex' | 'focus_keyword' | 'seo_title' | 'meta_description'>): PostSummary {
  const publishedAt = date(row.published_at)
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    cover: row.cover,
    categoryId: row.category_id,
    tags: row.tags ?? [],
    status: postStatus(row.status, publishedAt),
    publishedAt,
    modifiedAt: date(row.content_updated_at) ?? publishedAt,
    updatedAt: new Date(row.updated_at),
    noindex: row.noindex,
    focusKeyword: row.focus_keyword,
    seoTitle: row.seo_title,
    metaDescription: row.meta_description,
  }
}

function toPost(row: PostRow): BlogPost {
  return {
    ...toSummary(row),
    keywords: row.keywords ?? [],
    content: row.content,
    canonicalUrl: row.canonical_url ?? '',
    archiveRedirect: row.archive_redirect,
    createdAt: new Date(row.created_at),
  }
}

// ——— Public reads (cached; every admin write expires BLOG_TAG) ———

/**
 * Live posts, newest first. Cached for minutes, so a scheduled post shows within the cache's revalidate window
 * (SPEC.md §2 asks ≤10 minutes) with no job: "live" is decided by the clock when the list is read.
 */
export async function livePosts(): Promise<PostSummary[]> {
  'use cache'
  cacheLife('minutes')
  cacheTag(BLOG_TAG)
  const rows = unwrap(await db().from('blog_posts').select(`${SUMMARY_COLUMNS}, content`).eq('status', 'published').lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).limit(500)) as PostRow[]
  // Cards show "n menit baca"; the content is read here once per cache window, not kept in the summary.
  return rows.map((row) => ({ ...toSummary(row), minutes: readingMinutes(analyzeDoc(row.content).words) }))
}

export async function blogCategories(): Promise<BlogCategory[]> {
  'use cache'
  cacheLife('minutes')
  cacheTag(BLOG_TAG)
  return unwrap(await db().from('blog_categories').select('id, slug, name, description').order('name')) as BlogCategory[]
}

export type PublicPost =
  | { kind: 'post'; post: BlogPost }
  | { kind: 'redirect'; to: string }
  | { kind: 'gone' }
  | null

/**
 * The post at `/blog/{slug}` for the public: live, a 301 (an old slug, or an archived post with a replacement), a 410
 * (archived without one), or null for a draft, a scheduled post or an unknown slug (a real 404).
 */
export async function publicPost(slug: string): Promise<PublicPost> {
  'use cache'
  cacheLife('minutes')
  cacheTag(BLOG_TAG)
  if (!isSlug(slug)) return null
  const row = unwrap(await db().from('blog_posts').select('*').eq('slug', slug).maybeSingle()) as PostRow | null
  if (!row) {
    const old = unwrap(await db().from('blog_slug_history').select('post_id').eq('slug', slug).maybeSingle()) as { post_id: string } | null
    if (!old) return null
    const current = unwrap(await db().from('blog_posts').select('slug, status, published_at, archive_redirect').eq('id', old.post_id).maybeSingle()) as Pick<PostRow, 'slug' | 'status' | 'published_at' | 'archive_redirect'> | null
    if (!current) return null
    const status = postStatus(current.status, date(current.published_at))
    if (status === 'published') return { kind: 'redirect', to: `/blog/${current.slug}` }
    if (status === 'archived') return current.archive_redirect ? { kind: 'redirect', to: current.archive_redirect } : { kind: 'gone' }
    return null
  }
  const status = postStatus(row.status, date(row.published_at))
  if (status === 'archived') return row.archive_redirect ? { kind: 'redirect', to: row.archive_redirect } : { kind: 'gone' }
  return status === 'published' ? { kind: 'post', post: toPost(row) } : null
}

/** Up to `count` live posts for "Artikel terkait": same category and shared tags first, then newest. */
export function relatedPosts(post: PostSummary, posts: PostSummary[], count = 3): PostSummary[] {
  const score = (other: PostSummary) =>
    (other.categoryId && other.categoryId === post.categoryId ? 2 : 0) + other.tags.filter((tag) => post.tags.includes(tag)).length
  return posts
    .filter((other) => other.id !== post.id)
    .map((other, index) => ({ other, index, score: score(other) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, count)
    .map(({ other }) => other)
}

// ——— Admin (every caller checks requireAdmin() first) ———

export async function adminPosts(): Promise<PostSummary[]> {
  const rows = unwrap(await db().from('blog_posts').select(SUMMARY_COLUMNS).order('updated_at', { ascending: false }).limit(1000)) as PostRow[]
  return rows.map(toSummary)
}

export async function adminPost(id: string): Promise<BlogPost | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  const row = unwrap(await db().from('blog_posts').select('*').eq('id', id).maybeSingle()) as PostRow | null
  return row ? toPost(row) : null
}

/** Live posts the checks compare a post against (cannibalization, duplicate titles and metas). */
export async function comparablePosts(): Promise<OtherPost[]> {
  const rows = unwrap(await db().from('blog_posts').select('id, title, slug, seo_title, meta_description, focus_keyword').eq('status', 'published')) as Pick<PostRow, 'id' | 'title' | 'slug' | 'seo_title' | 'meta_description' | 'focus_keyword'>[]
  return rows.map((row) => ({ id: row.id, title: row.title, slug: row.slug, seoTitle: row.seo_title, metaDescription: row.meta_description, focusKeyword: row.focus_keyword }))
}

/** Slugs in use by another post, now or as one of its old URLs. */
async function slugTaken(slug: string, postId: string): Promise<boolean> {
  const [post, old] = await Promise.all([
    db().from('blog_posts').select('id').eq('slug', slug).neq('id', postId).maybeSingle(),
    db().from('blog_slug_history').select('post_id').eq('slug', slug).neq('post_id', postId).maybeSingle(),
  ])
  return Boolean(unwrap(post) || unwrap(old))
}

/** A new empty draft with a placeholder slug; the editor derives the real one from the title. */
export async function createDraft(adminId: string): Promise<string> {
  const taken = (unwrap(await db().from('blog_posts').select('slug').like('slug', 'draf-%')) as { slug: string }[]).map((row) => row.slug)
  const slug = uniqueSlug(`draf-${Date.now().toString(36)}`, taken)
  const row = unwrap(await db().from('blog_posts').insert({ slug, author_id: adminId }).select('id').single()) as { id: string }
  return row.id
}

function inputColumns(input: BlogPostInput) {
  return {
    title: input.title,
    slug: input.slug,
    seo_title: input.seoTitle,
    meta_description: input.metaDescription,
    excerpt: input.excerpt,
    focus_keyword: input.focusKeyword,
    keywords: input.keywords,
    content: input.content,
    cover: input.cover,
    category_id: input.categoryId,
    tags: input.tags,
    noindex: input.noindex,
    canonical_url: input.canonicalUrl || null,
  }
}

/** Parses the editor's payload; refuses a document too large to be a real article and an invalid slug. */
export function parseEditorPayload(value: unknown): BlogPostInput {
  const input = parsePostInput(value, isBlogImage)
  if (JSON.stringify(input.content).length > MAX_CONTENT_BYTES) throw new BlogError('Isi artikel terlalu besar untuk disimpan.')
  // A slug saved mid-typing ("cara-") is finished here, as the field does on blur.
  input.slug = slugify(input.slug) || slugify(input.title)
  if (!isSlug(input.slug)) throw new BlogError('Slug hanya boleh huruf kecil, angka, dan tanda hubung (maks. 60).')
  return input
}

export interface SaveResult {
  updatedAt: string
}

/**
 * Saves the editor's state (drafts and archived posts; a live one only from publishPost). A published post's old
 * slug is kept for its 301. Keeps a version at most every two minutes, or now when `keepVersion`.
 */
export async function savePost(id: string, adminId: string, input: BlogPostInput, options: { keepVersion?: boolean; allowLive?: boolean } = {}): Promise<SaveResult> {
  const current = await adminPost(id)
  if (!current) throw new BlogError('Artikel tidak ditemukan.')
  // A live post changes only through publishPost, which runs the blockers first; autosave never touches it.
  if (!options.allowLive && (current.status === 'published' || current.status === 'scheduled')) {
    throw new BlogError('Artikel ini sudah terbit atau terjadwal: simpan lewat tombol Perbarui.')
  }
  if (await slugTaken(input.slug, id)) throw new BlogError(`Slug "${input.slug}" sudah dipakai artikel lain.`)
  const now = new Date().toISOString()
  const wasPublic = current.status === 'published' || current.status === 'archived'
  if (wasPublic && current.slug !== input.slug) {
    // The old URL points at this post, whatever its slug becomes; a slug taken back stops being an old one.
    unwrap(await db().from('blog_slug_history').upsert({ slug: current.slug, post_id: id }))
    unwrap(await db().from('blog_slug_history').delete().eq('slug', input.slug))
  }
  const row = unwrap(await db().from('blog_posts').update({
    ...inputColumns(input),
    updated_at: now,
  }).eq('id', id).select('updated_at').single()) as { updated_at: string }
  await keepVersion(id, adminId, input, options.keepVersion === true)
  return { updatedAt: row.updated_at }
}

async function keepVersion(postId: string, adminId: string, input: BlogPostInput, force: boolean) {
  const latest = unwrap(await db().from('blog_post_versions').select('created_at').eq('post_id', postId).order('created_at', { ascending: false }).limit(1)) as { created_at: string }[]
  if (!force && latest[0] && Date.now() - new Date(latest[0].created_at).getTime() < VERSION_EVERY_MS) return
  unwrap(await db().from('blog_post_versions').insert({ post_id: postId, snapshot: input, saved_by: adminId }))
  const all = unwrap(await db().from('blog_post_versions').select('id').eq('post_id', postId).order('created_at', { ascending: false })) as { id: string }[]
  const stale = all.slice(VERSIONS_KEPT).map((version) => version.id)
  if (stale.length > 0) unwrap(await db().from('blog_post_versions').delete().in('id', stale))
}

export interface PostVersion {
  id: string
  createdAt: Date
  title: string
  words: number
}

export async function postVersions(postId: string): Promise<PostVersion[]> {
  const rows = unwrap(await db().from('blog_post_versions').select('id, created_at, snapshot').eq('post_id', postId).order('created_at', { ascending: false }).limit(VERSIONS_KEPT)) as { id: string; created_at: string; snapshot: BlogPostInput }[]
  return rows.map((row) => ({ id: row.id, createdAt: new Date(row.created_at), title: row.snapshot.title ?? '', words: analyzeDoc(row.snapshot.content).words }))
}

export async function versionSnapshot(postId: string, versionId: string): Promise<BlogPostInput | null> {
  const row = unwrap(await db().from('blog_post_versions').select('snapshot').eq('post_id', postId).eq('id', versionId).maybeSingle()) as { snapshot: unknown } | null
  return row ? parsePostInput(row.snapshot, isBlogImage) : null
}

/** Why the post can't go out yet, checked on the server exactly as the editor shows it. */
export async function serverBlockers(id: string, input: BlogPostInput): Promise<Check[]> {
  return publishBlockers(input, analyzeDoc(input.content, renderOptions()), { slugTaken: await slugTaken(input.slug, id) })
}

/**
 * Publishes now or at `at` (scheduled). A post already live keeps its first publication date unless rescheduled
 * to a later one; its dateModified starts as its publication date.
 */
export async function publishPost(id: string, adminId: string, input: BlogPostInput, at: Date | null, contentUpdate = false): Promise<Check[]> {
  const blockers = await serverBlockers(id, input)
  if (blockers.length > 0) return blockers
  const current = await adminPost(id)
  if (!current) throw new BlogError('Artikel tidak ditemukan.')
  await savePost(id, adminId, input, { keepVersion: true, allowLive: true })
  const live = current.status === 'published' || current.status === 'scheduled'
  const when = at ?? (live && current.publishedAt ? current.publishedAt : new Date())
  // dateModified: the publication date at first, then only a save marked as a real content update moves it.
  const modified = live && current.status === 'published' && current.modifiedAt && !contentUpdate ? current.modifiedAt : contentUpdate && current.status === 'published' ? new Date() : when
  unwrap(await db().from('blog_posts').update({
    status: 'published',
    published_at: when.toISOString(),
    content_updated_at: modified.toISOString(),
    archive_redirect: null,
  }).eq('id', id))
  return []
}

export async function unpublishPost(id: string): Promise<void> {
  unwrap(await db().from('blog_posts').update({ status: 'draft', published_at: null, updated_at: new Date().toISOString() }).eq('id', id))
}

/** Archives a live post: its URL answers 301 to `redirect` (a site path), or 410 when that is null. */
export async function archivePost(id: string, redirect: string | null): Promise<void> {
  if (redirect !== null && !(redirect.startsWith('/') && !redirect.startsWith('//'))) throw new BlogError('URL pengganti harus path di situs ini, mis. /blog.')
  unwrap(await db().from('blog_posts').update({ status: 'archived', archive_redirect: redirect, updated_at: new Date().toISOString() }).eq('id', id).in('status', ['published', 'archived']))
}

/** Deletes a post that never went public, with its images left for a later cleanup (they may be reused). */
export async function deleteDraft(id: string): Promise<void> {
  const current = await adminPost(id)
  if (!current) return
  if (current.status !== 'draft') throw new BlogError('Hanya draf yang bisa dihapus. Arsipkan artikel yang sudah terbit.')
  unwrap(await db().from('blog_posts').delete().eq('id', id))
}

// ——— Categories ———

export async function saveCategory(input: { id?: string; name: string; slug: string; description: string }): Promise<string> {
  const name = input.name.trim().slice(0, 80)
  const slug = slugify(input.slug) || slugify(name)
  if (!name) throw new BlogError('Nama kategori wajib diisi.')
  if (!isSlug(slug)) throw new BlogError('Slug kategori hanya huruf kecil, angka, dan tanda hubung.')
  const description = input.description.trim().slice(0, 2000)
  const clash = unwrap(await db().from('blog_categories').select('id').eq('slug', slug).maybeSingle()) as { id: string } | null
  if (clash && clash.id !== input.id) throw new BlogError(`Slug kategori "${slug}" sudah dipakai.`)
  if (input.id) {
    unwrap(await db().from('blog_categories').update({ name, slug, description }).eq('id', input.id))
    return input.id
  }
  const row = unwrap(await db().from('blog_categories').insert({ name, slug, description }).select('id').single()) as { id: string }
  return row.id
}

export async function deleteCategory(id: string): Promise<void> {
  unwrap(await db().from('blog_categories').delete().eq('id', id))
}
