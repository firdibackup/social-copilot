'use client'

import { useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/** The worker checks every channel each minute; the page reads its status again this often while it is shown. */
const REFRESH_MS = 20_000

/** Reloads the page's server data on a timer and when the tab is shown again, keeping what is typed in its forms. */
export function LiveRefresh() {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  useEffect(() => {
    if (pending) return
    const refresh = () => {
      if (document.visibilityState === 'visible') startTransition(() => router.refresh())
    }
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [pending, router])
  return null
}
