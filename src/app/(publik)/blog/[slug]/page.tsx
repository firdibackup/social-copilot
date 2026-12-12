import type { Metadata } from 'next'
import { notFound, permanentRedirect } from 'next/navigation'
import { JsonLd } from '@/components/json-ld'
import { blogCategories, livePosts, publicPost, relatedPosts, renderOptions, type BlogPost } from '@/lib/blog'
import { titleTag } from '@/lib/blog-options'
import { analyzeDoc, type DocImage } from '@/lib/blog-render'
import { breadcrumbNode, organizationNode, socialMetadata } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import { ArticleView } from '../article-view'
import { BLOG_COPY, blogAlternates, Crumbs } from '../blog-ui'

/** The live post, following an old slug or an archived post's replacement; 404 for anything else. */
async function load(params: PageProps<'/blog/[slug]'>['params']): Promise<BlogPost> {
  const found = await publicPost((await params).slug)
  if (found?.kind === 'redirect') permanentRedirect(found.to)
  if (found?.kind !== 'post') notFound()
  return found.post
}

const canonicalOf = (post: BlogPost) => post.canonicalUrl || `/blog/${post.slug}`

export async function generateMetadata({ params }: PageProps<'/blog/[slug]'>): Promise<Metadata> {
  const post = await load(params)
  const categories = await blogCategories()
  const category = categories.find((item) => item.id === post.categoryId)
  const title = titleTag(post.seoTitle, post.title)
  const social = await socialMetadata({ title: post.seoTitle || post.title, description: post.metaDescription, url: `/blog/${post.slug}`, type: 'article', image: post.cover?.crops.og ?? undefined })
  return {
    title,
    description: post.metaDescription,
    alternates: blogAlternates(canonicalOf(post)),
    robots: post.noindex ? { index: false, follow: true } : undefined,
    ...social,
    openGraph: {
      ...social.openGraph,
      type: 'article',
      publishedTime: post.publishedAt?.toISOString(),
      modifiedTime: post.modifiedAt?.toISOString(),
      section: category?.name,
      ...(post.cover ? { images: [{ url: post.cover.crops.og, width: 1200, height: 630, alt: post.cover.alt }] } : {}),
    },
  }
}

/** schema.org ImageObject with license data for a stock photo (SPEC.md §4). */
const imageObject = (image: Pick<DocImage, 'src' | 'credit'>) => ({
  '@type': 'ImageObject',
  contentUrl: image.src,
  creditText: image.credit ? `${image.credit.name}${image.credit.source ? ` / ${image.credit.source}` : ''}` : undefined,
  creator: image.credit ? { '@type': 'Person', name: image.credit.name } : undefined,
  license: image.credit?.license ?? undefined,
  acquireLicensePage: image.credit?.sourceUrl ?? undefined,
})

/** One article: its structured data, the breadcrumb, then the article itself (ArticleView). */
export default async function BlogArticlePage({ params }: PageProps<'/blog/[slug]'>) {
  const post = await load(params)
  const [categories, posts] = await Promise.all([blogCategories(), livePosts()])
  const category = categories.find((item) => item.id === post.categoryId)
  const doc = analyzeDoc(post.content, renderOptions())
  const related = relatedPosts(post, posts)
  const base = siteUrl().origin
  const url = `${base}/blog/${post.slug}`
  const stock = [...(post.cover?.kind === 'stock' ? [{ src: post.cover.src, credit: post.cover.credit }] : []), ...doc.images.filter((image) => image.kind === 'stock')]
  const crumbs = [
    { name: BLOG_COPY.home, path: '/' },
    { name: BLOG_COPY.blog, path: '/blog' },
    ...(category ? [{ name: category.name, path: `/blog/kategori/${category.slug}` }] : []),
  ]
  const breadcrumb = breadcrumbNode(base, crumbs)
  breadcrumb.itemListElement.push({ '@type': 'ListItem', position: crumbs.length + 1, name: post.title } as (typeof breadcrumb.itemListElement)[number])
  const cover = post.cover

  return (
    <>
      <JsonLd graph={[
        organizationNode(base),
        breadcrumb,
        {
          '@type': 'BlogPosting',
          '@id': `${url}#artikel`,
          headline: post.title.slice(0, 110),
          description: post.metaDescription,
          image: cover ? [cover.crops.wide, cover.crops.standard, cover.crops.square] : undefined,
          datePublished: post.publishedAt?.toISOString(),
          dateModified: (post.modifiedAt ?? post.publishedAt)?.toISOString(),
          author: { '@type': 'Person', name: BLOG_COPY.authorName, url: BLOG_COPY.authorUrl, sameAs: [BLOG_COPY.authorUrl] },
          publisher: { '@id': `${base}/#org` },
          mainEntityOfPage: url,
          inLanguage: 'id-ID',
          articleSection: category?.name,
          wordCount: doc.words,
        },
        ...stock.map(imageObject),
      ]} />
      <Crumbs items={[{ name: BLOG_COPY.home, href: '/' }, { name: BLOG_COPY.blog, href: '/blog' }, ...(category ? [{ name: category.name, href: `/blog/kategori/${category.slug}` }] : []), { name: post.title }]} />
      <ArticleView post={post} category={category} categories={categories} related={related} doc={doc} />
    </>
  )
}
