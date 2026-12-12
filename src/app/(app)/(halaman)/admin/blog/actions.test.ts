import { beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ admin: false }))

vi.mock('next/cache', () => ({ updateTag: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/lib/admin', () => ({ logAdminAction: vi.fn() }))
vi.mock('@/lib/auth', () => ({
  // The real requireAdmin answers anyone else with notFound(), which throws.
  requireAdmin: vi.fn(async () => {
    if (!auth.admin) throw new Error('NEXT_HTTP_ERROR_FALLBACK;404')
    return { id: 'admin-1', email: 'owner@example.com' }
  }),
}))
vi.mock('@/lib/blog', async () => {
  const actual = await vi.importActual<typeof import('@/lib/blog-options')>('@/lib/blog-options')
  class BlogError extends Error {}
  return {
    BLOG_TAG: 'blog',
    BlogError,
    parseEditorPayload: (value: unknown) => actual.parsePostInput(value, () => true),
    savePost: vi.fn(async () => ({ updatedAt: '2026-12-12T10:00:00Z' })),
    publishPost: vi.fn(async () => []),
    createDraft: vi.fn(), unpublishPost: vi.fn(), archivePost: vi.fn(), deleteDraft: vi.fn(), postVersions: vi.fn(), versionSnapshot: vi.fn(),
    saveCategory: vi.fn(), deleteCategory: vi.fn(),
  }
})
vi.mock('@/lib/blog-ai', () => ({ generateBlogImage: vi.fn(), isBlogImageStyle: () => true }))
vi.mock('@/lib/blog-stock', () => ({ pickStock: vi.fn(), searchStock: vi.fn() }))

const { archivePostAction, generateImageAction, publishPostAction, savePostAction, deleteCategoryAction } = await import('./actions')
const blog = await import('@/lib/blog')
const blogAi = await import('@/lib/blog-ai')

const ID = '00000000-0000-4000-8000-000000000001'

beforeEach(() => {
  vi.clearAllMocks()
  auth.admin = false
})

describe('blog admin actions', () => {
  it('refuse anyone who is not an admin before touching a post, a category or the image model', async () => {
    await expect(savePostAction(ID, { title: 'x', slug: 'x' })).rejects.toThrow('404')
    await expect(publishPostAction(ID, { title: 'x', slug: 'x' }, null)).rejects.toThrow('404')
    await expect(archivePostAction(ID, null)).rejects.toThrow('404')
    await expect(deleteCategoryAction(ID)).rejects.toThrow('404')
    await expect(generateImageAction({ prompt: 'meja kopi pagi hari', style: 'foto', alt: 'Meja kopi', cover: false })).rejects.toThrow('404')
    expect(blog.savePost).not.toHaveBeenCalled()
    expect(blog.publishPost).not.toHaveBeenCalled()
    expect(blog.archivePost).not.toHaveBeenCalled()
    expect(blog.deleteCategory).not.toHaveBeenCalled()
    expect(blogAi.generateBlogImage).not.toHaveBeenCalled()
  })

  it('save and publish for an admin, refusing an id that is not a post id', async () => {
    auth.admin = true
    expect(await savePostAction(ID, { title: 'Judul', slug: 'judul' })).toEqual({ ok: true, value: { updatedAt: '2026-12-12T10:00:00Z', slug: 'judul' } })
    expect(await publishPostAction(ID, { title: 'Judul', slug: 'judul' }, '2026-12-13T09:00')).toEqual({ ok: true, value: { blockers: [] } })
    expect(vi.mocked(blog.publishPost).mock.calls[0][3]?.toISOString()).toBe('2026-12-13T02:00:00.000Z')
    expect(await savePostAction('../etc', { title: 'x', slug: 'x' })).toEqual({ ok: false, error: 'Artikel tidak ditemukan.' })
  })
})
