'use server'

import { redirect } from 'next/navigation'
import { updateTag } from 'next/cache'
import { logAdminAction } from '@/lib/admin'
import { requireAdmin } from '@/lib/auth'
import {
  archivePost, BLOG_TAG, BlogError, createDraft, deleteCategory, deleteDraft, parseEditorPayload, postVersions, publishPost, saveCategory,
  savePost, unpublishPost, versionSnapshot, type PostVersion,
} from '@/lib/blog'
import { generateBlogImage, isBlogImageStyle } from '@/lib/blog-ai'
import { parseWib, type BlogCover, type BlogImageData, type BlogPostInput, type Check } from '@/lib/blog-options'
import { pickStock, searchStock, type StockPhoto } from '@/lib/blog-stock'
import { describeError } from '@/lib/errors'
import { isUuid } from '@/lib/params'

export type Result<T = null> = { ok: true; value: T } | { ok: false; error: string }

/** An action's work with the admin check first; a BlogError's text reaches the editor as it is. */
async function run<T>(work: (admin: Awaited<ReturnType<typeof requireAdmin>>) => Promise<T>): Promise<Result<T>> {
  const admin = await requireAdmin()
  try {
    return { ok: true, value: await work(admin) }
  } catch (error) {
    if (error instanceof BlogError) return { ok: false, error: error.message }
    console.error('[blog] aksi admin gagal:', describeError(error))
    return { ok: false, error: 'Gagal menyimpan. Coba lagi.' }
  }
}

const checkId = (id: unknown) => {
  if (!isUuid(id)) throw new BlogError('Artikel tidak ditemukan.')
  return id
}

export async function createPostAction(): Promise<void> {
  const admin = await requireAdmin()
  const id = await createDraft(admin.id)
  redirect(`/admin/blog/${id}`)
}

/** A draft's autosave and "Simpan"; `keepVersion` saves a version now. Live posts save through publishPostAction. */
export async function savePostAction(id: string, payload: unknown, options: { keepVersion?: boolean } = {}): Promise<Result<{ updatedAt: string; slug: string }>> {
  return run(async (admin) => {
    const input = parseEditorPayload(payload)
    const saved = await savePost(checkId(id), admin.id, input, { keepVersion: options.keepVersion === true })
    updateTag(BLOG_TAG)
    return { updatedAt: saved.updatedAt, slug: input.slug }
  })
}

/**
 * Publishes now, or schedules for `at` (the editor's WIB datetime); for a live post it saves the edits (live posts
 * don't autosave). Blocked posts come back with their reasons.
 */
export async function publishPostAction(id: string, payload: unknown, at: string | null, contentUpdate = false): Promise<Result<{ blockers: Check[] }>> {
  return run(async (admin) => {
    const input = parseEditorPayload(payload)
    const when = at ? parseWib(at) : null
    if (at && !when) throw new BlogError('Waktu terbit tidak valid.')
    const blockers = await publishPost(checkId(id), admin.id, input, when, contentUpdate === true)
    if (blockers.length === 0) {
      updateTag(BLOG_TAG)
      await logAdminAction(admin, 'publish_post', null, { postId: id, slug: input.slug, at: when?.toISOString() ?? 'now' })
    }
    return { blockers }
  })
}

export async function unpublishPostAction(id: string): Promise<Result> {
  return run(async (admin) => {
    await unpublishPost(checkId(id))
    updateTag(BLOG_TAG)
    await logAdminAction(admin, 'unpublish_post', null, { postId: id })
    return null
  })
}

/** `redirect` is a site path for the 301, or null for 410 Gone. */
export async function archivePostAction(id: string, redirectTo: string | null): Promise<Result> {
  return run(async (admin) => {
    await archivePost(checkId(id), redirectTo?.trim() || null)
    updateTag(BLOG_TAG)
    await logAdminAction(admin, 'archive_post', null, { postId: id, redirect: redirectTo || 410 })
    return null
  })
}

export async function deleteDraftAction(id: string): Promise<Result> {
  return run(async (admin) => {
    await deleteDraft(checkId(id))
    await logAdminAction(admin, 'delete_post', null, { postId: id })
    return null
  })
}

export async function versionsAction(id: string): Promise<Result<PostVersion[]>> {
  return run(async () => postVersions(checkId(id)))
}

export async function versionAction(id: string, versionId: string): Promise<Result<BlogPostInput>> {
  return run(async () => {
    const snapshot = isUuid(versionId) ? await versionSnapshot(checkId(id), versionId) : null
    if (!snapshot) throw new BlogError('Versi tidak ditemukan.')
    return snapshot
  })
}

export async function saveCategoryAction(input: { id?: string; name: string; slug: string; description: string }): Promise<Result<string>> {
  return run(async () => {
    const id = await saveCategory({ ...input, id: input.id && isUuid(input.id) ? input.id : undefined })
    updateTag(BLOG_TAG)
    return id
  })
}

export async function deleteCategoryAction(id: string): Promise<Result> {
  return run(async () => {
    if (!isUuid(id)) throw new BlogError('Kategori tidak ditemukan.')
    await deleteCategory(id)
    updateTag(BLOG_TAG)
    return null
  })
}

export async function generateImageAction(input: { prompt: string; style: string; alt: string; cover: boolean }): Promise<Result<BlogImageData | BlogCover>> {
  return run(async (admin) => {
    if (!isBlogImageStyle(input.style)) throw new BlogError('Pilih gaya gambar.')
    return generateBlogImage(admin.id, { prompt: String(input.prompt ?? ''), style: input.style, alt: String(input.alt ?? ''), cover: input.cover === true })
  })
}

export async function searchStockAction(query: string, page = 1): Promise<Result<StockPhoto[]>> {
  return run(async () => searchStock(String(query ?? ''), Number(page) || 1))
}

export async function pickStockAction(id: string, input: { alt: string; caption: string; cover: boolean }): Promise<Result<BlogImageData | BlogCover>> {
  return run(async () => pickStock(String(id), { alt: String(input.alt ?? ''), caption: String(input.caption ?? ''), cover: input.cover === true }))
}
