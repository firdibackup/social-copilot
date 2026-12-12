import { BLOG_COPY, BlogList, listMetadata } from './blog-ui'

export const generateMetadata = () => listMetadata({ title: BLOG_COPY.heading, description: BLOG_COPY.description, path: '/blog' })

/** /blog: the newest article large, the rest as cards, 12 per page (SPEC.md §1). */
export default function BlogPage() {
  return <BlogList page={1} />
}
