import { blogRoute } from '@/lib/blog-redirects'
import { isSlug } from '@/lib/blog-render'
import { describeError } from '@/lib/errors'
import { db, unwrap } from '@/lib/supabase'

/**
 * A click on a blog post's sign-up button (`blog_cta_click`, blog SPEC §11), sent by the page as a beacon whose body
 * is the post's slug. Only live posts count; nothing about the visitor is kept.
 */
export async function POST(request: Request) {
  const slug = (await request.text()).trim().slice(0, 61)
  if (!isSlug(slug) || (await blogRoute(`/blog/${slug}`)).status !== 200) return new Response(null, { status: 400 })
  try {
    unwrap(await db().from('blog_cta_clicks').insert({ slug }))
  } catch (error) {
    console.error('[blog] klik CTA gagal dicatat:', describeError(error))
  }
  return new Response(null, { status: 204 })
}
