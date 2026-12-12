import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { Suspense } from 'react'
import landing from '@/components/landing/landing.module.css'
import { LoadingState } from '@/components/loading-state'
import { requireAdmin } from '@/lib/auth'
import { adminPost, blogCategories, renderOptions } from '@/lib/blog'
import { analyzeDoc, imageTag, readingMinutes } from '@/lib/blog-render'
import { BLOG_COPY } from '@/app/(publik)/blog/blog-ui'
import styles from '@/app/(publik)/blog/blog.module.css'

export const metadata: Metadata = { title: 'Pratinjau · Blog', robots: { index: false, follow: false } }

/** A draft as the public page would show it, for admins only (X-Robots-Tag noindex from next.config). */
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
  const category = (await blogCategories()).find((item) => item.id === post.categoryId)
  const doc = analyzeDoc(post.content, renderOptions())
  return (
    <div className={landing.landing}>
      <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Pratinjau dari versi tersimpan terakhir. Tidak diindeks. <Link href={`/admin/blog/${post.id}`} className="underline">Kembali ke editor</Link></p>
      <article className={styles.article} style={{ padding: 0 }}>
        <header className={styles.articleHead}>
          {category && <span className={styles.pill}>{category.name}</span>}
          <h1>{post.title || '(tanpa judul)'}</h1>
          {post.excerpt && <p className={styles.lead}>{post.excerpt}</p>}
          <p className={styles.meta}><span>{BLOG_COPY.authorName}</span><span>{BLOG_COPY.minutes(readingMinutes(doc.words))}</span></p>
        </header>
        {post.cover && (
          <figure className={styles.cover}>
            <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: imageTag(post.cover, { lcp: true }) }} />
          </figure>
        )}
        <div className={styles.columns} style={{ gridTemplateColumns: 'minmax(0, 720px)' }}>
          <div className={styles.body} dangerouslySetInnerHTML={{ __html: doc.html }} />
        </div>
      </article>
    </div>
  )
}
