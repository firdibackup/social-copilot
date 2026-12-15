'use client'

import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'
import { PiArrowSquareOut, PiFireDuotone } from 'react-icons/pi'
import type { EditorDetail } from './editor-query'

type Story = NonNullable<EditorDetail['story']>

/** "Sumber: SINDOnews · 14 Desember 2026", a link to the article the Boost carousel is made from. */
export function BoostSourceLink({ story }: { story: Story }) {
  const t = useTranslations('editor.design')
  const locale = useLocale()
  const date = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'id-ID', { dateStyle: 'long', timeZone: 'Asia/Jakarta' }).format(new Date(story.publishedAt))
  return (
    <a href={story.url} target="_blank" rel="noopener noreferrer nofollow"
      className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-ink underline underline-offset-2 hover:text-accent-deep">
      {t('boostSource', { source: story.source, date })}<PiArrowSquareOut size={13} aria-hidden="true" className="shrink-0" />
    </a>
  )
}

/** Fills the empty post in Boost mode before Buat is pressed: the story's photo, headline, summary and source. */
export function BoostStory({ story }: { story: Story }) {
  const t = useTranslations('editor.design')
  const [broken, setBroken] = useState(false)
  return (
    <section data-tour="boost-berita" aria-label={t('boostStory')} className="absolute inset-0 flex flex-col overflow-hidden bg-white text-left">
      {story.imageUrl && !broken && (
        // The outlet's own thumbnail from its server: next/image would proxy and store it.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={story.imageUrl} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)}
          className="min-h-0 w-full flex-1 object-cover object-[50%_30%]" />
      )}
      <div className="my-auto shrink-0 space-y-1.5 px-4 pt-3 pb-2">
        <p className="flex items-center gap-1.5 text-xs font-medium text-accent-deep">
          <PiFireDuotone size={14} aria-hidden="true" />{t('boostStory')}
        </p>
        <h2 className="line-clamp-4 text-base leading-snug font-semibold text-ink">{story.title}</h2>
        {story.summary && <p className="line-clamp-2 text-xs leading-relaxed text-ink-muted">{story.summary}</p>}
        <BoostSourceLink story={story} />
      </div>
    </section>
  )
}
