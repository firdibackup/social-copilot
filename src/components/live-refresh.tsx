'use client'

import { useEffect, useTransition } from 'react'
import { useRouter } from 'next/navigation'

/** Reloads the page's server data on a timer and when the tab is shown again, keeping what is typed in its forms. */
export function LiveRefresh({ everyMs }: { everyMs: number }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  useEffect(() => {
    if (pending) return
    const refresh = () => {
      if (document.visibilityState === 'visible') startTransition(() => router.refresh())
    }
    const timer = setInterval(refresh, everyMs)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [pending, router, everyMs])
  return null
}
