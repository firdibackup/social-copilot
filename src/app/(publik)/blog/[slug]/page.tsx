import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'
import { ArrowUpRight } from 'lucide-react'
import { JsonLd } from '@/components/json-ld'
import { blogCategories, livePosts, publicPost, relatedPosts, renderOptions, type BlogPost } from '@/lib/blog'
import { titleTag } from '@/lib/blog-options'
import { analyzeDoc, imageTag, readingMinutes, type DocImage } from '@/lib/blog-render'
import { breadcrumbNode, organizationNode, socialMetadata } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import { BLOG_COPY, blogAlternates, Crumbs, formatDate, PostCard } from '../blog-ui'
import styles from '../blog.module.css'
import { CtaBeacon } from './cta-beacon'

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

/**
 * One article: breadcrumb, H1, cover (the LCP image), the body rendered on the server through the allowlist, a
 * table of contents from its H2/H3, then the author box, the sign-up CTA and related articles.
 */
export default async function BlogArticlePage({ params }: PageProps<'/blog/[slug]'>) {
  const post = await load(params)
  const [categories, posts] = await Promise.all([blogCategories(), livePosts()])
  const category = categories.find((item) => item.id === post.categoryId)
  const byId = new Map(categories.map((item) => [item.id, item]))
  const doc = analyzeDoc(post.content, renderOptions())
  const toc = doc.headings.filter((heading) => heading.level <= 3)
  const related = relatedPosts(post, posts)
  const base = siteUrl().origin
  const url = `${base}/blog/${post.slug}`
  const updated = post.modifiedAt && post.publishedAt && post.modifiedAt.getTime() - post.publishedAt.getTime() > 60_000 ? post.modifiedAt : null
  const stock = [...(post.cover?.kind === 'stock' ? [{ src: post.cover.src, credit: post.cover.credit }] : []), ...doc.images.filter((image) => image.kind === 'stock')]
  const crumbs = [
    { name: BLOG_COPY.home, path: '/' },
    { name: BLOG_COPY.blog, path: '/blog' },
    ...(category ? [{ name: category.name, path: `/blog/kategori/${category.slug}` }] : []),
  ]
  const breadcrumb = breadcrumbNode(base, crumbs)
  breadcrumb.itemListElement.push({ '@type': 'ListItem', position: crumbs.length + 1, name: post.title } as (typeof breadcrumb.itemListElement)[number])
  const cover = post.cover
  const coverCaption = cover ? cover.caption : ''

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
          author: { '@id': `${base}/#org` },
          publisher: { '@id': `${base}/#org` },
          mainEntityOfPage: url,
          inLanguage: 'id-ID',
          articleSection: category?.name,
          wordCount: doc.words,
        },
        ...stock.map(imageObject),
      ]} />
      <Crumbs items={[{ name: BLOG_COPY.home, href: '/' }, { name: BLOG_COPY.blog, href: '/blog' }, ...(category ? [{ name: category.name, href: `/blog/kategori/${category.slug}` }] : []), { name: post.title }]} />
      <article className={styles.article}>
        <header className={styles.articleHead}>
          {category && <Link href={`/blog/kategori/${category.slug}`} className={styles.pill}>{category.name}</Link>}
          <h1>{post.title}</h1>
          {post.excerpt && <p className={styles.lead}>{post.excerpt}</p>}
          <p className={styles.meta}>
            <span>{BLOG_COPY.authorName}</span>
            {post.publishedAt && <time dateTime={post.publishedAt.toISOString()}>{formatDate(post.publishedAt)}</time>}
            {updated && <span>{BLOG_COPY.updated} <time dateTime={updated.toISOString()}>{formatDate(updated)}</time></span>}
            <span>{BLOG_COPY.minutes(readingMinutes(doc.words))}</span>
          </p>
        </header>
        {cover && (
          <figure className={styles.cover}>
            {/* imageTag escapes every attribute; the cover is the LCP image, so it loads eagerly with high priority. */}
            <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: imageTag(cover, { lcp: true, sizes: '(min-width: 1000px) 960px, 100vw' }) }} />
            {(coverCaption || cover.credit) && (
              <figcaption>
                {coverCaption}
                {cover.credit && <>{coverCaption ? ' ' : ''}Foto: {cover.credit.url ? <a href={cover.credit.url} rel="noopener" target="_blank">{cover.credit.name}</a> : cover.credit.name}{cover.credit.source && <> / {cover.credit.sourceUrl ? <a href={cover.credit.sourceUrl} rel="noopener" target="_blank">{cover.credit.source}</a> : cover.credit.source}</>}</>}
              </figcaption>
            )}
          </figure>
        )}
        <div className={styles.columns}>
          <div>
            {toc.length >= 2 && (
              <details className={styles.tocMobile}>
                <summary>{BLOG_COPY.onThisPage}</summary>
                <ol>{toc.map((heading) => <li key={heading.id} className={heading.level === 3 ? styles.sub : undefined}><a href={`#${heading.id}`}>{heading.text}</a></li>)}</ol>
              </details>
            )}
            {/* analyzeDoc is the allowlist sanitizer (src/lib/blog-render.ts): stored JSON never reaches the page as HTML. */}
            <div className={styles.body} dangerouslySetInnerHTML={{ __html: doc.html }} />
            <aside className={styles.author} aria-label={BLOG_COPY.authorName}>
              <Image src="/brand/carousely-mark.webp" alt="" width={48} height={48} />
              <div>
                <strong>{BLOG_COPY.authorName}</strong>
                <p>{BLOG_COPY.authorBio}</p>
              </div>
            </aside>
            <section className={styles.cta} aria-labelledby="blog-cta">
              <div>
                <h2 id="blog-cta">{BLOG_COPY.ctaTitle}</h2>
                <p>{BLOG_COPY.ctaText}</p>
              </div>
              <Link href={`/daftar?ref=blog-${post.slug}`}>{BLOG_COPY.ctaButton} <ArrowUpRight size={16} aria-hidden="true" /></Link>
            </section>
          </div>
          {toc.length >= 2 && (
            <nav className={styles.toc} aria-labelledby="toc-heading">
              <p id="toc-heading">{BLOG_COPY.onThisPage}</p>
              <ol>{toc.map((heading) => <li key={heading.id} className={heading.level === 3 ? styles.sub : undefined}><a href={`#${heading.id}`}>{heading.text}</a></li>)}</ol>
            </nav>
          )}
        </div>
        {related.length > 0 && (
          <section className={styles.related} aria-labelledby="related-heading">
            <h2 id="related-heading">{BLOG_COPY.related}</h2>
            <ul className={styles.grid}>
              {related.map((item) => <li key={item.id}><PostCard post={item} category={item.categoryId ? byId.get(item.categoryId) : undefined} headingLevel={3} /></li>)}
            </ul>
          </section>
        )}
        <CtaBeacon slug={post.slug} />
      </article>
    </>
  )
}
