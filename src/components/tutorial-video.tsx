'use client'

import { useTranslations } from 'next-intl'
import { Play } from 'lucide-react'
import { useState } from 'react'

/** The 6-minute tutorial on YouTube (owner, 21 Dec 2026). */
const VIDEO_ID = '7OkaRvK55Zg'

/**
 * A still with a play button. YouTube's player, and its cookies, load only once the button is pressed, so the page
 * stays light for whoever doesn't watch.
 */
export function TutorialVideo({ onPlay, className = '' }: { onPlay?: () => void; className?: string }) {
  const t = useTranslations('common.tutorialVideo')
  const [playing, setPlaying] = useState(false)

  return (
    <div className={`relative aspect-video w-full overflow-hidden rounded-2xl bg-ink ${className}`}>
      {playing ? (
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&rel=0`}
          title={t('title')}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
          className="absolute inset-0 size-full"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setPlaying(true)
            onPlay?.()
          }}
          aria-label={t('play')}
          className="group absolute inset-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- YouTube's own still, not a page asset */}
          <img src={`https://i.ytimg.com/vi/${VIDEO_ID}/hqdefault.jpg`} alt="" loading="lazy" className="size-full object-cover" />
          <span aria-hidden="true" className="absolute inset-0 m-auto flex size-16 items-center justify-center rounded-full bg-white/95 text-ink shadow-[0_10px_30px_-8px_rgb(0_0_0/0.6)] transition-transform duration-150 group-hover:scale-105">
            <Play size={26} className="ml-1 fill-current" />
          </span>
        </button>
      )}
    </div>
  )
}
