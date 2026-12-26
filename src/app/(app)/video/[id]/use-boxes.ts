'use client'

import { useEffect, useMemo, useState } from 'react'
import { cssFamily } from '@/lib/google-fonts'
import { VIDEO_SIZES, type VideoDoc } from '@/lib/video/doc'
import { itemBoxes, type Box } from '@/lib/video/engine/boxes'

/** Where everything on the canvas is at `ms`, in video pixels. Measured again when a font arrives. */
export function useBoxes(doc: VideoDoc, ms: number, on: boolean): Box[] {
  const [ctx] = useState(() => typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d'))
  const [fonts, setFonts] = useState(0)
  useEffect(() => {
    const loaded = () => setFonts((n) => n + 1)
    document.fonts.addEventListener('loadingdone', loaded)
    return () => document.fonts.removeEventListener('loadingdone', loaded)
  }, [])
  const { width, height } = VIDEO_SIZES[doc.ratio]
  // `fonts` is not read: it is here so the text is measured again with the font that arrived.
  return useMemo(() => ctx && on ? itemBoxes(ctx, doc, ms, { fontFamily: cssFamily }, width, height) : [], [ctx, doc, ms, on, width, height, fonts]) // eslint-disable-line react-hooks/exhaustive-deps
}
