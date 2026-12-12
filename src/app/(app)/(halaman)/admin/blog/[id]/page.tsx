import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { LoadingState } from '@/components/loading-state'
import { requireAdmin } from '@/lib/auth'
import { adminPost, adminPosts, blogCategories, comparablePosts } from '@/lib/blog'
import { stockConfigured } from '@/lib/blog-stock'
import { guideArticles, guideHref } from '@/lib/guide'
import { BlogEditor, type LinkTarget } from './blog-editor'

export const metadata: Metadata = { title: 'Editor blog · Admin' }
/** Generate AI waits for the image model, which can take a minute or two. */
export const maxDuration = 300

const PAGES: LinkTarget[] = [
  { title: 'Fitur', href: '/fitur', group: 'Halaman' },
  { title: 'Harga', href: '/harga', group: 'Halaman' },
  { title: 'Panduan', href: '/panduan', group: 'Halaman' },
  { title: 'FAQ', href: '/faq', group: 'Halaman' },
  { title: 'Kontak', href: '/kontak', group: 'Halaman' },
  { title: 'Daftar', href: '/daftar', group: 'Halaman' },
]

export default function BlogEditorPage({ params }: PageProps<'/admin/blog/[id]'>) {
  return (
    <Suspense fallback={<LoadingState variant="table" label="Membuka editor…" />}>
      <Editor params={params} />
    </Suspense>
  )
}

async function Editor({ params }: Pick<PageProps<'/admin/blog/[id]'>, 'params'>) {
  await connection()
  await requireAdmin()
  const { id } = await params
  const post = await adminPost(id)
  if (!post) notFound()
  const [categories, others, all] = await Promise.all([blogCategories(), comparablePosts(), adminPosts()])
  const targets: LinkTarget[] = [
    ...PAGES,
    ...guideArticles('id').map((article) => ({ title: article.title, href: guideHref(article), group: 'Panduan' })),
    ...all.filter((item) => item.status === 'published' && item.id !== post.id).map((item) => ({ title: item.title, href: `/blog/${item.slug}`, group: 'Blog' })),
  ]
  return <BlogEditor post={post} categories={categories} others={others} targets={targets} stockReady={stockConfigured()} storageOrigin={process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''} />
}
