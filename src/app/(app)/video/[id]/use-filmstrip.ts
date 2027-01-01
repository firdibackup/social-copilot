'use client'

import { useEffect, useState } from 'react'
import { plainUrl } from '@/lib/video/client'

const HEIGHT = 56
const MOST = 16
const cache = new Map<string, Promise<string[]>>()
/** One video is read at a time: a phone can't decode many at once. */
let queue: Promise<unknown> = Promise.resolve()

/** Pictures spread evenly over a video file; empty until they are read, and when they can't be. */
export function useFilmstrip(assetId: string | null, url: string | null): readonly string[] {
  const [got, setGot] = useState<{ id: string; frames: string[] } | null>(null)
  useEffect(() => {
    if (!assetId || !url) return
    let live = true
    let job = cache.get(assetId)
    if (!job) {
      const next = queue.then(() => read(plainUrl(url)))
      queue = next
      cache.set(assetId, next)
      job = next
    }
    void job.then((frames) => {
      // A link that had run out is tried again with the next one.
      if (!frames.length) cache.delete(assetId)
      else if (live) setGot({ id: assetId, frames })
    })
    return () => { live = false }
  }, [assetId, url])
  return got && got.id === assetId ? got.frames : []
}

async function read(url: string): Promise<string[]> {
  const video = document.createElement('video')
  const wait = (event: string) => new Promise<void>((done, fail) => {
    const stop = (error?: Error) => {
      clearTimeout(timer)
      video.removeEventListener(event, ok)
      video.removeEventListener('error', bad)
      if (error) fail(error)
      else done()
    }
    const ok = () => stop()
    const bad = () => stop(new Error('video'))
    const timer = setTimeout(bad, 8000)
    video.addEventListener(event, ok)
    video.addEventListener('error', bad)
  })
  try {
    const loaded = wait('loadeddata')
    Object.assign(video, { crossOrigin: 'anonymous', muted: true, preload: 'auto', playsInline: true, src: url })
    await loaded
    if (!Number.isFinite(video.duration) || !video.videoWidth) return []
    const canvas = document.createElement('canvas')
    canvas.height = HEIGHT
    canvas.width = Math.max(1, Math.round((HEIGHT * video.videoWidth) / video.videoHeight))
    const context = canvas.getContext('2d')!
    const count = Math.min(MOST, Math.max(2, Math.ceil(video.duration)))
    const frames: string[] = []
    for (let i = 0; i < count; i++) {
      const sought = wait('seeked')
      video.currentTime = ((i + 0.5) * video.duration) / count
      await sought
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      frames.push(canvas.toDataURL('image/jpeg', 0.6))
    }
    return frames
  } catch {
    return []
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}
