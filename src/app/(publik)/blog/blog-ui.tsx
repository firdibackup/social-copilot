import type { Metadata } from 'next'
import Link from 'next/link'
import { JsonLd } from '@/components/json-ld'
import landing from '@/components/landing/landing.module.css'
import { blogCategories, livePosts, PAGE_SIZE, type BlogCategory, type PostSummary } from '@/lib/blog'
import { imageTag } from '@/lib/blog-render'
import { breadcrumbNode, organizationNode, socialMetadata } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import styles from './blog.module.css'

/**
 * The blog is Indonesian only (SPEC.md §3: no hreflang while it has one language), so its own words live here
 * rather than in the ID/EN catalogs; proxy.ts renders every /blog page in Indonesian whatever the visitor's cookie.
 */
export const BLOG_COPY = {
  name: 'Blog Carousely',
  heading: 'Blog Carousely',
  description: 'Tips konten Instagram untuk UMKM dan kreator: carousel, ide konten, jadwal posting, dan cara membaca hasilnya.',
  home: 'Beranda',
  blog: 'Blog',
  breadcrumb: 'Breadcrumb',
  categories: 'Kategori',
  all: 'Semua',
  empty: 'Artikel pertama sedang disiapkan. Sementara itu, lihat Panduan Carousely.',
  emptyLink: 'Buka Panduan',
  previous: 'Sebelumnya',
  next: 'Berikutnya',
  page: (n: number) => `Halaman ${n}`,
  minutes: (n: number) => `${n} menit baca`,
  updated: 'Diperbarui',
  onThisPage: 'Daftar isi',
  related: 'Artikel terkait',
  authorName: 'Tim Carousely',
  authorBio: 'Tim di balik Carousely, aplikasi untuk merencanakan, membuat, dan menjadwalkan konten Instagram. Kami menulis dari pengalaman membantu UMKM dan kreator mengelola konten.',
  ctaTitle: 'Coba Carousely gratis',
  ctaText: 'Buat carousel Instagram dari ide sampai jadwal posting, dalam satu aplikasi.',
  ctaButton: 'Daftar gratis',
  rss: 'Blog Carousely',
} as const

export const RSS_PATH = '/blog/rss.xml'
export const blogAlternates = (canonical: string): Metadata['alternates'] => ({ canonical, types: { 'application/rss+xml': [{ url: RSS_PATH, title: BLOG_COPY.rss }] } })

const dateFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })
export const formatDate = (date: Date) => dateFormat.format(date)

export function Crumbs({ items }: { items: { name: string; href?: string }[] }) {
  return (
    <nav aria-label={BLOG_COPY.breadcrumb} className={landing.crumbs}>
      <ol>{items.map((item) => <li key={item.name} aria-current={item.href ? undefined : 'page'}>{item.href ? <Link href={item.href}>{item.name}</Link> : item.name}</li>)}</ol>
    </nav>
  )
}

export function PostCard({ post, category, featured = false, headingLevel = 2 }: { post: PostSummary; category?: BlogCategory; featured?: boolean; headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const image = post.cover
    ? imageTag({ src: post.cover.src, alt: post.cover.alt, width: post.cover.width, height: post.cover.height, widths: post.cover.widths }, { lcp: featured, sizes: featured ? '(min-width: 1000px) 600px, 100vw' : '(min-width: 1000px) 340px, (min-width: 760px) 50vw, 100vw' })
    : ''
  return (
    <Link href={`/blog/${post.slug}`} className={styles.card}>
      {/* The image tag comes from imageTag, which escapes every attribute. */}
      {image && <span dangerouslySetInnerHTML={{ __html: image }} style={{ display: 'contents' }} />}
      <span className={styles.cardBody}>
        {category && <span className={styles.pill}>{category.name}</span>}
        <Heading>{post.title}</Heading>
        {post.excerpt && <p>{post.excerpt}</p>}
        {post.publishedAt && <span className={styles.meta}><time dateTime={post.publishedAt.toISOString()}>{formatDate(post.publishedAt)}</time></span>}
      </span>
    </Link>
  )
}

export function CategoryChips({ categories, current }: { categories: BlogCategory[]; current?: string }) {
  if (categories.length === 0) return null
  return (
    <nav aria-label={BLOG_COPY.categories}>
      <ul className={styles.chips}>
        <li><Link href="/blog" aria-current={current ? undefined : 'page'}>{BLOG_COPY.all}</Link></li>
        {categories.map((category) => (
          <li key={category.id}><Link href={`/blog/kategori/${category.slug}`} aria-current={current === category.slug ? 'page' : undefined}>{category.name}</Link></li>
        ))}
      </ul>
    </nav>
  )
}

/** Categories that have at least one live article: the only ones with a public page (SPEC.md §1). */
export function liveCategories(categories: BlogCategory[], posts: PostSummary[]): BlogCategory[] {
  const used = new Set(posts.map((post) => post.categoryId))
  return categories.filter((category) => used.has(category.id))
}

/** Page `page` of the list; null past the last page. Page 1 always exists, even empty. */
export function pageOf<T>(items: T[], page: number): T[] | null {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE))
  if (!Number.isInteger(page) || page < 1 || page > pages) return null
  return items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
}

export const pageHref = (base: string, page: number) => (page === 1 ? base : `${base}/halaman/${page}`)

export async function listMetadata({ title, description, path }: { title: string; description: string; path: string }): Promise<Metadata> {
  return { title, description, alternates: blogAlternates(path), ...(await socialMetadata({ title, description, url: path })) }
}

/** /blog (and its pages) or one category: intro, category chips, the cards, paging, and CollectionPage data. */
export async function BlogList({ page, category }: { page: number; category?: BlogCategory }) {
  const [posts, categories] = await Promise.all([livePosts(), blogCategories()])
  const scoped = category ? posts.filter((post) => post.categoryId === category.id) : posts
  // A category lists all its articles; only /blog pages by 12 (SPEC.md §1).
  const shown = category ? scoped : (pageOf(scoped, page) ?? [])
  const pages = category ? 1 : Math.max(1, Math.ceil(scoped.length / PAGE_SIZE))
  const byId = new Map(categories.map((item) => [item.id, item]))
  const base = siteUrl().origin
  const listPath = category ? `/blog/kategori/${category.slug}` : '/blog'
  const crumbs = [{ name: BLOG_COPY.home, path: '/' }, { name: BLOG_COPY.blog, path: '/blog' }, ...(category ? [{ name: category.name, path: listPath }] : [])]
  const heading = category ? category.name : BLOG_COPY.heading
  const description = category ? category.description : BLOG_COPY.description
  const featured = !category && page === 1 ? shown[0] : undefined
  const rest = featured ? shown.slice(1) : shown

  return (
    <>
      <JsonLd graph={[
        organizationNode(base),
        breadcrumbNode(base, crumbs),
        {
          '@type': 'CollectionPage',
          '@id': `${base}${pageHref(listPath, page)}#halaman`,
          url: `${base}${pageHref(listPath, page)}`,
          name: heading,
          description,
          inLanguage: 'id-ID',
          isPartOf: { '@type': 'WebSite', name: 'Carousely', url: `${base}/` },
          publisher: { '@id': `${base}/#org` },
        },
      ]} />
      <Crumbs items={[{ name: BLOG_COPY.home, href: '/' }, ...(category ? [{ name: BLOG_COPY.blog, href: '/blog' }, { name: category.name }] : [{ name: BLOG_COPY.blog }])]} />
      <div className={styles.wrap}>
        <header className={styles.listIntro}>
          <h1>{heading}{page > 1 ? ` · ${BLOG_COPY.page(page)}` : ''}</h1>
          <p>{description}</p>
        </header>
        <CategoryChips categories={liveCategories(categories, posts)} current={category?.slug} />
        {shown.length === 0 ? (
          <p className={styles.empty}>{BLOG_COPY.empty} <Link href="/panduan" className={landing.guideLink}>{BLOG_COPY.emptyLink}</Link></p>
        ) : (
          <ul className={styles.grid}>
            {featured && <li className={styles.featured}><PostCard post={featured} category={featured.categoryId ? byId.get(featured.categoryId) : undefined} featured /></li>}
            {rest.map((post) => <li key={post.id}><PostCard post={post} category={post.categoryId ? byId.get(post.categoryId) : undefined} /></li>)}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label={BLOG_COPY.page(page)} className={styles.pager}>
            {page > 1 && <Link href={pageHref(listPath, page - 1)} rel="prev">← {BLOG_COPY.previous}</Link>}
            {page < pages && <Link href={pageHref(listPath, page + 1)} rel="next">{BLOG_COPY.next} →</Link>}
          </nav>
        )}
      </div>
    </>
  )
}
