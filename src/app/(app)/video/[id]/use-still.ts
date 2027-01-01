'use client'

import { useEffect, useRef, useState } from 'react'
import { openFilm, stillOfFilm, stillOfImage, type Still } from '@/lib/video/cover-browser'
import type { VideoMedia } from '@/lib/video/options'

/**
 * The picture of a file, for a film the one at `atMs`. While another is on its way the last one stays, with `ready` false.
 * Its link lives as long as it is shown.
 */
export function useStill(file: VideoMedia | undefined, atMs: number): { still: Still | null; ready: boolean; failed: boolean } {
  const url = file?.url ?? null
  const isFilm = file?.kind === 'video'
  const key = url ? `${url}@${isFilm ? atMs : 0}` : ''
  const [made, setMade] = useState<{ key: string; still: Still } | null>(null)
  const [failed, setFailed] = useState('')
  const film = useRef<{ url: string; opened: Promise<HTMLVideoElement> } | null>(null)
  /** One film answers one question at a time. */
  const line = useRef<Promise<unknown>>(Promise.resolve())

  useEffect(() => {
    if (!url) return
    let current = true
    const take = async (): Promise<Still | null> => {
      if (!current) return null
      if (!isFilm) return stillOfImage(url)
      if (film.current?.url !== url) film.current = { url, opened: openFilm(url) }
      return stillOfFilm(await film.current.opened, atMs)
    }
    // A slider passes many moments on its way.
    const timer = setTimeout(() => {
      line.current = line.current.then(take).then((still) => {
        if (!still) return
        if (current) setMade({ key, still })
        else URL.revokeObjectURL(still.url)
      }).catch(() => {
        film.current = null
        if (current) setFailed(key)
      })
    }, 200)
    return () => { current = false; clearTimeout(timer) }
  }, [url, isFilm, atMs, key])
  useEffect(() => () => { if (made) URL.revokeObjectURL(made.still.url) }, [made])

  return { still: url ? made?.still ?? null : null, ready: !url || made?.key === key, failed: failed !== '' && failed === key }
}
