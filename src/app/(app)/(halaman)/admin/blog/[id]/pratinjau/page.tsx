import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import landing from '@/components/landing/landing.module.css'
import { LoadingState } from '@/components/loading-state'
import { requireAdmin } from '@/lib/auth'
import { adminPost, blogCategories, livePosts, relatedPosts, renderOptions } from '@/lib/blog'
import { analyzeDoc } from '@/lib/blog-render'
import { ArticleView } from '@/app/(publik)/blog/article-view'

export const metadata: Metadata = { title: 'Pratinjau · Blog', robots: { index: false, follow: false } }

/** A draft in the public article layout (TOC, author box, CTA, related articles), for admins only (X-Robots-Tag noindex from next.config). */
export default function BlogPreviewPage({ params }: PageProps<'/admin/blog/[id]/pratinjau'>) {
  return (
    <Suspense fallback={<LoadingState variant="table" label="Memuat pratinjau…" />}>
      <Preview params={params} />
    </Suspense>
  )
}

async function Preview({ params }: Pick<PageProps<'/admin/blog/[id]/pratinjau'>, 'params'>) {
  await connection()
  await requireAdmin()
  const post = await adminPost((await params).id)
  if (!post) notFound()
  const [categories, posts] = await Promise.all([blogCategories(), livePosts()])
  const category = categories.find((item) => item.id === post.categoryId)
  const doc = analyzeDoc(post.content, renderOptions())
  return (
    <div className={landing.landing}>
      <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Pratinjau dari versi tersimpan terakhir. Tidak diindeks. <Link href={`/admin/blog/${post.id}`} className="underline">Kembali ke editor</Link></p>
      <ArticleView post={post} category={category} categories={categories} related={relatedPosts(post, posts)} doc={doc} preview />
    </div>
  )
}
