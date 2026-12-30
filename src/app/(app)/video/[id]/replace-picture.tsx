'use client'

import { Replace, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import type { Clip } from '@/lib/video/doc'
import type { VideoMedia } from '@/lib/video/options'
import { Chips, cx, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { PictureGrid } from './picture-grid'
import { UploadButton, UploadRows } from './uploads'
import type { Place } from './use-library'

/** Gives the picked clip another picture: its length, transition and motion stay, and the credit follows the picture. */
export function ReplacePicture({ clip }: { clip: Clip }) {
  const { media: actions, library, say, replacing, replacePicture } = useEditor()
  const t = useTranslations('video')
  const open = replacing === clip.id
  const [place, setPlace] = useState<Place>('mine')
  const { load } = library
  useEffect(() => { if (open) load(place) }, [open, place, load])
  const now = clip.media.kind === 'color' ? null : clip.media.assetId
  const files = library[place]?.filter((file) => file.kind !== 'audio' && file.status === 'ready' && file.id !== now)
  const put = (file: VideoMedia) => {
    actions.replace?.(file)
    replacePicture(null)
    say(t('kanvas.replace.done'))
  }
  return (
    <div className="space-y-3 border-b border-hairline px-4 py-3">
      <button type="button" aria-expanded={open} className={cx(SECONDARY, 'h-9 w-full')} onClick={() => replacePicture(open ? null : clip.id)}><Replace size={16} aria-hidden="true" />{t('kanvas.replace.button')}</button>
      <UploadRows from="media" />
      {open && (
        <>
          <p className="text-xs leading-relaxed text-ink-muted">{t('kanvas.replace.hint')}</p>
          <Chips label={t('media.place')} value={place} options={[['mine', t('media.allVideos')], ['aset', t('media.fromAset')]]} onChange={setPlace} />
          {library.error && <p role="alert" className="text-xs text-red-800">{t(`errors.${library.error}`)}</p>}
          {!files && !library.error && <p role="status" className="text-xs text-ink-muted">{t('kanvas.replace.loading')}</p>}
          {files?.length === 0 && <p className="text-xs text-ink-muted">{t('kanvas.replace.empty')}</p>}
          {!!files?.length && (
            <PictureGrid files={files} put={put} />
          )}
          <UploadButton from="media" accept="video/mp4,video/quicktime,video/webm,.mkv,image/jpeg,image/png,image/webp,image/avif" done={put} className={cx(SECONDARY, 'h-9 w-full')}><Upload size={16} aria-hidden="true" />{t('kanvas.replace.upload')}</UploadButton>
        </>
      )}
    </div>
  )
}
