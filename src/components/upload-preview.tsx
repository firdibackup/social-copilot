'use client'

import { useCallback } from 'react'
import type { AssetKind } from '@/lib/video/options'

/** The file itself while it is on its way, straight from the computer. What the browser can't show stays empty, so put an icon behind it. */
export function UploadPreview({ file, kind }: { file: File; kind: AssetKind }) {
  const show = useCallback((node: HTMLImageElement | HTMLVideoElement | null) => {
    if (!node) return
    const url = URL.createObjectURL(file)
    // A phone shows nothing of a video until it is asked for a moment.
    node.src = kind === 'video' ? `${url}#t=0.1` : url
    return () => URL.revokeObjectURL(url)
  }, [file, kind])
  if (kind === 'audio') return null
  return kind === 'video'
    ? <video ref={show} muted playsInline preload="metadata" aria-hidden="true" tabIndex={-1} className="absolute inset-0 size-full object-cover" />
    // eslint-disable-next-line @next/next/no-img-element -- a file of this computer
    : <img ref={show} alt="" decoding="async" className="absolute inset-0 size-full object-cover" />
}
