'use client'

import { useTranslations } from 'next-intl'
import type { Media } from '@/lib/video/doc'

const NAME = { image: 'photo', video: 'video', color: 'color', adjust: 'adjust' } as const

/** What a layer is called in lists. */
export function useMediaName() {
  const t = useTranslations('video.timeline')
  return (media: Media) => (media.kind === 'group' ? media.name : t(NAME[media.kind]))
}
