import { notFound, permanentRedirect } from 'next/navigation'
import { livePosts } from '@/lib/blog'
import { BLOG_COPY, BlogList, listMetadata, pageOf } from '../../blog-ui'

const pageNumber = (value: string) => (/^[1-9]\d{0,3}$/.test(value) ? Number(value) : NaN)

export async function generateMetadata({ params }: PageProps<'/blog/halaman/[page]'>) {
  const page = pageNumber((await params).page)
  return listMetadata({ title: `${BLOG_COPY.heading} · ${BLOG_COPY.page(page)}`, description: BLOG_COPY.description, path: `/blog/halaman/${page}` })
}

/** /blog/halaman/N: each page canonical to itself and indexable (SPEC.md §1); page 1 lives at /blog. */
export default async function BlogPagedPage({ params }: PageProps<'/blog/halaman/[page]'>) {
  const page = pageNumber((await params).page)
  if (page === 1) permanentRedirect('/blog')
  if (!pageOf(await livePosts(), page)) notFound()
  return <BlogList page={page} />
}
