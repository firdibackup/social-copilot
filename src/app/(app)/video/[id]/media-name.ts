'use client'

import { useTranslations } from 'next-intl'
import type { Overlay } from '@/lib/video/doc'

const NAME = { image: 'photo', video: 'video', color: 'color', adjust: 'adjust' } as const

/** What a layer is called in lists. */
export function useMediaName() {
  const t = useTranslations('video.timeline')
  const shapes = useTranslations('video.choices.shape')
  return ({ media, shape }: Pick<Overlay, 'media' | 'shape'>) => (media.kind === 'group' ? media.name : shape ? shapes(shape.kind) : t(NAME[media.kind]))
}
