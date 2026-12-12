'use client'

import { useEffect } from 'react'

/** Counts clicks on this post's sign-up buttons (`blog_cta_click`): the closing box and any CTA block in the text. */
export function CtaBeacon({ slug }: { slug: string }) {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('article a[href^="/daftar"]') : null
      if (link) navigator.sendBeacon?.('/api/blog/cta', slug)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [slug])
  return null
}
