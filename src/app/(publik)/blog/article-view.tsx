import Link from 'next/link'
import type { BlogCategory, BlogPost, PostSummary } from '@/lib/blog'
import { analyzeDoc, imageTag, readingMinutes } from '@/lib/blog-render'
import { BLOG_COPY, BlogCta, formatDate, PostCard } from './blog-ui'
import styles from './blog.module.css'
import { CtaBeacon } from './[slug]/cta-beacon'

/**
 * One article as readers see it: H1, cover (the LCP image), the body rendered on the server through the allowlist, a
 * table of contents from its H2/H3, then the author box, the sign-up CTA and related articles. The admin preview
 * renders the same view, so a draft looks as it will once published.
 */
export function ArticleView({ post, category, categories, related, doc, preview = false }: {
  post: BlogPost
  category?: BlogCategory
  categories: BlogCategory[]
  related: PostSummary[]
  doc: ReturnType<typeof analyzeDoc>
  preview?: boolean
}) {
  const byId = new Map(categories.map((item) => [item.id, item]))
  const toc = doc.headings.filter((heading) => heading.level <= 3)
  const updated = post.modifiedAt && post.publishedAt && post.modifiedAt.getTime() - post.publishedAt.getTime() > 60_000 ? post.modifiedAt : null
  const cover = post.cover
  const coverCaption = cover ? cover.caption : ''

  // Inside the app shell the preview drops the side padding the shell already gives.
  return (
    <article className={preview ? `${styles.article} ${styles.articlePreview}` : styles.article}>
      <header className={styles.articleHead}>
        {category && (preview ? <span className={styles.pill}>{category.name}</span> : <Link href={`/blog/kategori/${category.slug}`} className={styles.pill}>{category.name}</Link>)}
        <h1>{post.title || '(tanpa judul)'}</h1>
        {post.excerpt && <p className={styles.lead}>{post.excerpt}</p>}
        <p className={styles.meta}>
          <a href={BLOG_COPY.authorUrl} rel="author noopener" target="_blank">{BLOG_COPY.authorName}</a>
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
          <aside className={styles.author} aria-label={`${BLOG_COPY.writtenBy} ${BLOG_COPY.authorName}`}>
            <span className={styles.authorAvatar} aria-hidden="true">FA</span>
            <div>
              <strong>{BLOG_COPY.writtenBy} {BLOG_COPY.authorName}</strong>
              <p>{BLOG_COPY.authorBio}</p>
              <a href={BLOG_COPY.authorUrl} rel="author noopener" target="_blank">{BLOG_COPY.authorLink} ↗</a>
            </div>
          </aside>
          <BlogCta source={`blog-${post.slug}`} />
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
      {/* A preview click is the admin's own: it is not counted as a blog CTA click. */}
      {!preview && <CtaBeacon slug={post.slug} />}
    </article>
  )
}
