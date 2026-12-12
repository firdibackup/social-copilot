import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { requireAdmin } from '@/lib/auth'
import { adminPosts, blogCategories, type PostSummary } from '@/lib/blog'
import type { PostStatus } from '@/lib/blog-options'
import { stockConfigured } from '@/lib/blog-stock'
import { createPostAction } from './actions'
import { CategoryManager } from './category-manager'

export const metadata: Metadata = { title: 'Blog · Admin' }

const STATUS: Record<PostStatus, { label: string; className: string }> = {
  draft: { label: 'Draf', className: 'bg-zinc-100 text-zinc-700' },
  scheduled: { label: 'Terjadwal', className: 'bg-amber-100 text-amber-800' },
  published: { label: 'Terbit', className: 'bg-emerald-100 text-emerald-800' },
  archived: { label: 'Arsip', className: 'bg-rose-100 text-rose-800' },
}

const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jakarta' })

export default function AdminBlogPage() {
  return (
    <Suspense fallback={<LoadingState variant="table" label="Memuat artikel…" />}>
      <BlogAdmin />
    </Suspense>
  )
}

async function BlogAdmin() {
  await connection()
  await requireAdmin()
  const [posts, categories] = await Promise.all([adminPosts(), blogCategories()])
  const names = new Map(categories.map((category) => [category.id, category.name]))
  const groups: { status: PostStatus; posts: PostSummary[] }[] = (['draft', 'scheduled', 'published', 'archived'] as const)
    .map((status) => ({ status, posts: posts.filter((post) => post.status === status) }))

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900">Artikel blog</h2>
          <p className="text-sm text-zinc-500">{posts.length} artikel · <Link href="/blog" className="underline" target="_blank">Lihat /blog</Link>{stockConfigured() ? '' : ' · Stok foto belum dikonfigurasi (PEXELS_API_KEY)'}</p>
        </div>
        <form action={createPostAction}>
          <button type="submit" className="inline-flex h-10 items-center rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-700">+ Artikel baru</button>
        </form>
      </div>

      {groups.map(({ status, posts: list }) => (
        <section key={status} aria-labelledby={`blog-${status}`} className="space-y-2">
          <h3 id={`blog-${status}`} className="text-sm font-semibold text-zinc-700">{STATUS[status].label} <span className="font-normal text-zinc-400">({list.length})</span></h3>
          {list.length === 0 ? (
            <p className="text-sm text-zinc-400">Belum ada.</p>
          ) : (
            <ul className="divide-y divide-zinc-100 overflow-hidden rounded-xl border border-zinc-200 bg-white">
              {list.map((post) => (
                <li key={post.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[post.status].className}`}>{STATUS[post.status].label}</span>
                  <Link href={`/admin/blog/${post.id}`} className="min-w-0 flex-1 truncate font-medium text-zinc-900 hover:underline">{post.title || '(tanpa judul)'}</Link>
                  <span className="text-xs text-zinc-500">{post.categoryId ? names.get(post.categoryId) : 'Tanpa kategori'}</span>
                  <span className="text-xs text-zinc-500">
                    {post.status === 'scheduled' && post.publishedAt ? `Terbit ${when.format(post.publishedAt)} WIB` : `Diubah ${when.format(post.updatedAt)}`}
                  </span>
                  {post.status === 'published' && <Link href={`/blog/${post.slug}`} target="_blank" className="text-xs text-indigo-600 hover:underline">Buka</Link>}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <CategoryManager categories={categories} />
    </div>
  )
}
