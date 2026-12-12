import { notFound } from 'next/navigation'
import { blogCategories, livePosts } from '@/lib/blog'
import { BlogList, listMetadata } from '../../blog-ui'

/** A category with at least one live article; an empty or unknown one is a real 404 (SPEC.md §1). */
async function load(slug: string) {
  const [categories, posts] = await Promise.all([blogCategories(), livePosts()])
  const category = categories.find((item) => item.slug === slug)
  return category && posts.some((post) => post.categoryId === category.id) ? category : null
}

export async function generateMetadata({ params }: PageProps<'/blog/kategori/[slug]'>) {
  const category = await load((await params).slug)
  if (!category) return {}
  const description = category.description.replace(/\s+/g, ' ').trim()
  return listMetadata({ title: `${category.name} · Blog`, description: description.length > 155 ? `${description.slice(0, 154).replace(/\s+\S*$/, '')}…` : description, path: `/blog/kategori/${category.slug}` })
}

export default async function BlogCategoryPage({ params }: PageProps<'/blog/kategori/[slug]'>) {
  const category = await load((await params).slug)
  if (!category) notFound()
  return <BlogList page={1} category={category} />
}
