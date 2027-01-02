import type { BrandReference } from './brand-options'

const TITLE_MAX = 80

/** What a post is called on its cover: the first line of its caption that holds words, without hashtags. */
export function captionTitle(caption: string | null): string | undefined {
  const line = caption?.split('\n').map((part) => part.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s+/g, ' ').trim()).find((part) => /[\p{L}\p{N}]/u.test(part))
  if (!line || line.length <= TITLE_MAX) return line
  return `${line.slice(0, TITLE_MAX).replace(/\s+\S*$/, '')}…`
}

/** The account's own posts with their captions' first line; other designs are left as they are. */
export function withTitles(groups: BrandReference[], posts: readonly { permalink: string | null; caption: string | null }[]): BrandReference[] {
  const captions = new Map(posts.map((post) => [post.permalink, post.caption]))
  return groups.map((group) => {
    const title = group.source === 'instagram' && group.permalink ? captionTitle(captions.get(group.permalink) ?? null) : undefined
    return title ? { ...group, title } : group
  })
}
