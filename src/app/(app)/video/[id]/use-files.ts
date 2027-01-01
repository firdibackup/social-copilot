'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { videoApi } from '@/lib/video/client'
import type { VideoMedia } from '@/lib/video/options'

/** Links to files hold for an hour. */
const RENEW_MS = 45 * 60_000

/** The files the document may name, with links that are asked again before or when they run out. */
export function useFiles(first: VideoMedia[]) {
  const [files, setFiles] = useState<Record<string, VideoMedia>>(() => Object.fromEntries(first.map((file) => [file.id, file])))
  const ids = useRef<string[]>([])
  const asked = useRef(0)
  useEffect(() => { ids.current = Object.keys(files) }, [files])
  const addFiles = useCallback((more: VideoMedia[]) => setFiles((before) => ({ ...before, ...Object.fromEntries(more.map((file) => [file.id, file])) })), [])
  const renew = useCallback(async () => {
    // A file that stays broken would otherwise be asked for without end.
    if (!ids.current.length || Date.now() - asked.current < 60_000) return
    asked.current = Date.now()
    for (let i = 0; i < ids.current.length; i += 100) {
      const answer = await videoApi<{ media: VideoMedia[] }>(`media?ids=${ids.current.slice(i, i + 100).join(',')}`).catch(() => null)
      if (answer) addFiles(answer.media)
    }
  }, [addFiles])
  useEffect(() => {
    const timer = setInterval(() => void renew(), RENEW_MS)
    return () => clearInterval(timer)
  }, [renew])
  return { files, addFiles, renew }
}
