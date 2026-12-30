'use client'

import { useEffect, useRef } from 'react'
import { emptyDoc, newClip } from '@/lib/video/defaults'
import type { VideoDoc } from '@/lib/video/doc'
import { loadDocFontsInBrowser } from '@/lib/video/engine/browser/fonts'
import { drawFrame } from '@/lib/video/engine/draw'
import { superPreset } from '@/lib/video/presets'

const SAMPLE = {
  id: 'Kedai kecil ini selalu ramai. Bukan karena murah, tapi karena rasanya. Resepnya cuma tiga bahan.',
  en: 'This small café is always full. Not because it is cheap, but because of the taste. The recipe has only three parts.',
}
const PHOTOS = ['/templates/demo/foto-sangrai.jpg', '/templates/demo/foto-jendela.jpg']
const SIZE = { width: 270, height: 480 }
/** Where it stands still for who asked for less motion: the opening words, all there. */
const STILL_MS = 1900

function sample(styleId: string, language: 'id' | 'en'): { doc: VideoDoc; loopMs: number } {
  let at = 0
  const words = SAMPLE[language].split(' ').map((text) => {
    const startMs = at
    at += 190 + text.length * 32 + (/[.,]$/.test(text) ? 240 : 0)
    return { text, startMs, endMs: at - 20 }
  })
  const loopMs = at + 700
  const doc = emptyDoc()
  const clips = PHOTOS.map((assetId) => newClip({ kind: 'image', assetId }, Math.ceil(loopMs / PHOTOS.length), { motion: 'zoomIn' }))
  return { doc: { ...doc, clips, captions: { ...doc.captions, ...superPreset(styleId)!.look, words } }, loopMs }
}

/** A text style as it moves, drawn by the engine that draws the reel. */
export default function StylePreview({ styleId, language }: { styleId: string; language: 'id' | 'en' }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pictures = useRef(new Map<string, HTMLImageElement>())
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const { doc, loopMs } = sample(styleId, language)
    let live = true
    let frame = 0
    const picture = (assetId: string) => {
      const image = pictures.current.get(assetId)
      return image ? { source: image, width: image.naturalWidth, height: image.naturalHeight } : null
    }
    const photo = async (url: string) => {
      const image = pictures.current.get(url) ?? Object.assign(new Image(), { src: url })
      await image.decode()
      pictures.current.set(url, image)
    }
    // Without a photo or a font it still shows how the words move.
    void Promise.allSettled([loadDocFontsInBrowser(doc), ...PHOTOS.map(photo)]).then(() => {
      if (!live) return
      const draw = (ms: number) => drawFrame(ctx, doc, ms, { epoch: 1, picture, still: picture })
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return draw(STILL_MS)
      const start = performance.now()
      const tick = (now: number) => {
        draw(Math.max(0, now - start) % loopMs)
        frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    })
    return () => { live = false; cancelAnimationFrame(frame) }
  }, [styleId, language])
  return <canvas ref={canvas} {...SIZE} aria-hidden="true" className="block size-full" />
}
