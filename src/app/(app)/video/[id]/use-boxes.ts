'use client'

import { useEffect, useMemo, useState } from 'react'
import { cssFamily } from '@/lib/google-fonts'
import { VIDEO_SIZES, type TextItem, type VideoDoc } from '@/lib/video/doc'
import { itemBoxes, type Box } from '@/lib/video/engine/boxes'
import { onCaptions, pinTexts, placed, placeTexts, roomFor } from '@/lib/video/engine/layout'

const fontFamily = (name: string) => cssFamily(name)
let measure: CanvasRenderingContext2D | null = null
/** A canvas of its own to measure text on, outside drawing. */
function measured<T>(work: (ctx: CanvasRenderingContext2D) => T, otherwise: T): T {
  measure ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
  return measure ? work(measure) : otherwise
}
/** A text as it is seen in the project's shape, which is what a control should start from. */
export const seenText = (doc: VideoDoc, item: TextItem) => measured((ctx) => placed(item, placeTexts(ctx, doc, { fontFamily }).get(item.id)), item)
/** The project with these texts put down where they are seen, before the owner moves them. */
export const pinnedDoc = (doc: VideoDoc, ids: readonly string[]) => measured((ctx) => pinTexts(ctx, doc, { fontFamily }, new Set(ids)), doc)
export const overSubtitles = (doc: VideoDoc, item: TextItem) => measured((ctx) => onCaptions(ctx, doc, { fontFamily }, seenText(doc, item)), false)
export const freeHeight = (doc: VideoDoc, item: TextItem) => measured((ctx) => roomFor(ctx, doc, { fontFamily }, item), item.transform.y)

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
  // `fonts` counts the fonts that have arrived, so the text is measured again with each.
  return useMemo(() => ctx && on ? itemBoxes(ctx, doc, ms, { fontFamily, epoch: fonts }, width, height) : [], [ctx, doc, ms, on, width, height, fonts])
}
