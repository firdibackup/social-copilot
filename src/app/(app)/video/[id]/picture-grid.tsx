'use client'

import { Film, Image as ImageIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { plainUrl } from '@/lib/video/client'
import type { VideoMedia } from '@/lib/video/options'
import { clock, cx, FOCUS } from './controls'

/** Pictures and films to pick one from. `current`: the one in use, where the choice stays open. */
export function PictureGrid({ files, put, current }: { files: readonly VideoMedia[]; put: (file: VideoMedia) => void; current?: string | null }) {
  const t = useTranslations('video')
  return (
    <ul className="grid max-h-64 grid-cols-3 gap-1.5 overflow-y-auto p-0.5">
      {files.map((file) => {
        const picture = file.posterUrl ?? (file.kind === 'image' ? file.url : null)
        const name = t('kanvas.replace.use', { name: file.title || t('media.unnamed') })
        const Icon = file.kind === 'video' ? Film : ImageIcon
        return (
          <li key={file.id}>
            <button type="button" aria-label={name} title={name} aria-pressed={current === undefined ? undefined : current === file.id} onClick={() => put(file)} className={cx('relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-md bg-zinc-100 text-ink-muted hover:opacity-80', FOCUS, current === file.id && 'ring-2 ring-accent')}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour, already small */}
              {picture ? <img src={plainUrl(picture)} alt="" loading="lazy" className="size-full object-cover" /> : <Icon size={20} aria-hidden="true" />}
              {file.durationMs > 0 && <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1 text-[10px] font-medium text-white tabular-nums">{clock(file.durationMs)}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
