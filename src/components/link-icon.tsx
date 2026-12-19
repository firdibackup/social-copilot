'use client'

import { LoaderCircle } from 'lucide-react'
import { useLinkStatus } from 'next/link'
import type { ReactNode } from 'react'

/** A link's icon, turned into a spinner while the page it opens is loading. Render it inside that <Link>. */
export function LinkIcon({ size, children }: { size: number; children: ReactNode }) {
  const { pending } = useLinkStatus()
  return pending
    ? <LoaderCircle size={size} aria-hidden="true" className="shrink-0 animate-spin text-accent-deep motion-reduce:animate-none" />
    : children
}
