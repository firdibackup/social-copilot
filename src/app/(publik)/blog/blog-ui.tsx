import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { JsonLd } from '@/components/json-ld'
import landing from '@/components/landing/landing.module.css'
import { blogCategories, livePosts, PAGE_SIZE, type BlogCategory, type PostSummary } from '@/lib/blog'
import { imageTag } from '@/lib/blog-render'
import { breadcrumbNode, organizationNode, socialMetadata } from '@/lib/seo'
import { siteUrl } from '@/lib/site'
import { getTrialOffer } from '@/lib/trial-offer'
import styles from './blog.module.css'

/**
 * The blog is Indonesian only (SPEC.md §3: no hreflang while it has one language), so its own words live here
 * rather than in the ID/EN catalogs; proxy.ts renders every /blog page in Indonesian whatever the visitor's cookie.
 */
export const BLOG_COPY = {
  name: 'Blog Carousely',
  heading: 'Blog Carousely',
  listHeading: 'Ide dan cara membuat konten Instagram untuk usahamu',
  listLead: 'Panduan praktis soal carousel, jadwal posting, dan ide konten untuk UMKM dan kreator di Indonesia.',
  categoryEyebrow: 'Kategori',
  count: (n: number) => `${n} artikel`,
  latest: 'Artikel terbaru',
  latestNote: 'Diurutkan dari yang terbaru',
  readMore: 'Baca artikel',
  homeHeading: 'Dari Blog Carousely',
  homeLink: 'Lihat semua artikel',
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
  authorName: 'Firdi Audi',
  authorUrl: 'https://www.linkedin.com/in/firdi-audi/',
  writtenBy: 'Ditulis oleh',
  authorBio: 'Menulis panduan praktis seputar konten Instagram untuk UMKM dan kreator di Blog Carousely.',
  authorLink: 'Profil LinkedIn',
  ctaTitle: 'Buat carousel pertamamu dari ide, bukan dari halaman kosong.',
  ctaText: (contents: number) => `Buat carousel Instagram dari ide sampai jadwal posting, dalam satu aplikasi. ${contents ? `${contents} carousel gratis` : 'Coba gratis'}, tanpa kartu kredit.`,
  ctaButton: 'Coba Carousely gratis',
  rss: 'Blog Carousely',
} as const

export const RSS_PATH = '/blog/rss.xml'
export const blogAlternates = (canonical: string): Metadata['alternates'] => ({ canonical, types: { 'application/rss+xml': [{ url: RSS_PATH, title: BLOG_COPY.rss }] } })

const dateFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })
export const formatDate = (date: Date) => dateFormat.format(date)

export function Crumbs({ items, wide = false }: { items: { name: string; href?: string }[]; wide?: boolean }) {
  return (
    <nav aria-label={BLOG_COPY.breadcrumb} className={wide ? `${landing.crumbs} ${styles.crumbsWide}` : landing.crumbs}>
      <ol>{items.map((item) => <li key={item.name} aria-current={item.href ? undefined : 'page'}>{item.href ? <Link href={item.href}>{item.name}</Link> : item.name}</li>)}</ol>
    </nav>
  )
}

export function PostCard({ post, category, featured = false, headingLevel = 2 }: { post: PostSummary; category?: BlogCategory; featured?: boolean; headingLevel?: 2 | 3 }) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const image = post.cover
    ? imageTag({ src: post.cover.src, alt: post.cover.alt, width: post.cover.width, height: post.cover.height, widths: post.cover.widths }, { lcp: featured, sizes: featured ? '(min-width: 1000px) 680px, 100vw' : '(min-width: 1000px) 380px, (min-width: 760px) 50vw, 100vw' })
    : ''
  return (
    <Link href={`/blog/${post.slug}`} className={styles.card}>
      {/* The image tag comes from imageTag, which escapes every attribute. */}
      {image && <span className={styles.cardImage} dangerouslySetInnerHTML={{ __html: image }} />}
      <span className={styles.cardBody}>
        {category && <span className={styles.pill}>{category.name}</span>}
        <Heading>{post.title}</Heading>
        {post.excerpt && <p>{post.excerpt}</p>}
        <PostMeta post={post} />
        {featured && <span className={styles.readMore}>{BLOG_COPY.readMore} <ArrowRight size={16} aria-hidden="true" /></span>}
      </span>
    </Link>
  )
}

/** "{date} · {n} menit baca" under a card. */
function PostMeta({ post }: { post: PostSummary }) {
  if (!post.publishedAt && !post.minutes) return null
  return (
    <span className={styles.meta}>
      {post.publishedAt && <time dateTime={post.publishedAt.toISOString()}>{formatDate(post.publishedAt)}</time>}
      {post.publishedAt && post.minutes ? <span aria-hidden="true">·</span> : null}
      {post.minutes ? <span>{BLOG_COPY.minutes(post.minutes)}</span> : null}
    </span>
  )
}

/** The dark sign-up box closing a list page or an article (SPEC-DESAIN §2); `ref` names where the visitor signed up from. */
export async function BlogCta({ source }: { source: string }) {
  const { contents } = await getTrialOffer()
  return (
    <section className={styles.cta} aria-labelledby="blog-cta">
      <div>
        <h2 id="blog-cta">{BLOG_COPY.ctaTitle}</h2>
        <p>{BLOG_COPY.ctaText(contents)}</p>
      </div>
      <Link href={`/daftar?ref=${source}`}>{BLOG_COPY.ctaButton} <ArrowUpRight size={16} aria-hidden="true" /></Link>
    </section>
  )
}

/** The home page's three newest articles, once there are at least three (blog SPEC §2); Indonesian only, like the blog. */
export async function LatestPosts() {
  const [posts, categories] = await Promise.all([livePosts(), blogCategories()])
  if (posts.length < 3) return null
  const byId = new Map(categories.map((item) => [item.id, item]))
  return (
    <section className={`${styles.wrap} ${styles.homeBlog}`} aria-labelledby="home-blog-heading">
      <div className={styles.sectionHead}>
        <h2 id="home-blog-heading">{BLOG_COPY.homeHeading}</h2>
        <Link href="/blog">{BLOG_COPY.homeLink} <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
      <ul className={styles.grid}>
        {posts.slice(0, 3).map((post) => <li key={post.id}><PostCard post={post} category={post.categoryId ? byId.get(post.categoryId) : undefined} headingLevel={3} /></li>)}
      </ul>
    </section>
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
  // The page name in data and titles stays "Blog Carousely"; the visible H1 and lead follow the design (SPEC-DESAIN §2).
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
      <Crumbs wide items={[{ name: BLOG_COPY.home, href: '/' }, ...(category ? [{ name: BLOG_COPY.blog, href: '/blog' }, { name: category.name }] : [{ name: BLOG_COPY.blog }])]} />
      <div className={styles.wrap}>
        <header className={styles.listIntro}>
          <p className={styles.eyebrow}>{category ? BLOG_COPY.categoryEyebrow : BLOG_COPY.heading}</p>
          <h1>{category ? category.name : BLOG_COPY.listHeading}{page > 1 ? ` · ${BLOG_COPY.page(page)}` : ''}</h1>
          <p>{category ? category.description : BLOG_COPY.listLead}</p>
        </header>
        <CategoryChips categories={liveCategories(categories, posts)} current={category?.slug} />
        {shown.length === 0 ? (
          <p className={styles.empty}>{BLOG_COPY.empty} <Link href="/panduan" className={landing.guideLink}>{BLOG_COPY.emptyLink}</Link></p>
        ) : category ? (
          <>
            <p className={styles.count}>{BLOG_COPY.count(shown.length)}</p>
            <ul className={styles.grid}>
              {shown.map((post) => <li key={post.id}><PostCard post={post} category={category} /></li>)}
            </ul>
          </>
        ) : (
          <>
            {featured && <div className={styles.featured}><PostCard post={featured} category={featured.categoryId ? byId.get(featured.categoryId) : undefined} featured /></div>}
            {rest.length > 0 && (
              <section aria-labelledby="latest-heading">
                <div className={styles.sectionHead}>
                  <h2 id="latest-heading">{BLOG_COPY.latest}</h2>
                  <span>{BLOG_COPY.latestNote}</span>
                </div>
                <ul className={styles.grid}>
                  {rest.map((post) => <li key={post.id}><PostCard post={post} category={post.categoryId ? byId.get(post.categoryId) : undefined} headingLevel={3} /></li>)}
                </ul>
              </section>
            )}
          </>
        )}
        {pages > 1 && (
          <nav aria-label={BLOG_COPY.page(page)} className={styles.pager}>
            {page > 1 && <Link href={pageHref(listPath, page - 1)} rel="prev">← {BLOG_COPY.previous}</Link>}
            <span>{BLOG_COPY.page(page)} dari {pages}</span>
            {page < pages && <Link href={pageHref(listPath, page + 1)} rel="next">{BLOG_COPY.next} →</Link>}
          </nav>
        )}
        {shown.length > 0 && <BlogCta source={category ? `blog-kategori-${category.slug}` : 'blog-index'} />}
      </div>
    </>
  )
}
