'use client'

import { HardDrive } from 'lucide-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useRef, type ReactNode } from 'react'
import { STORAGE_CLEANUP_HREF } from '@/components/storage-full'
import type { VideoMedia } from '@/lib/video/options'
import { ALERT, cx, Note, SECONDARY } from './controls'
import { useEditor, type PanelId } from './editor-context'

/** Opens the file picker and uploads what was picked. Dead while the storage is full. Files that are for no place in particular (`media` without `done`) are shown arriving in Media › Aset. */
export function UploadButton({ from, accept, className, recorded, done, children }: { from: PanelId; accept: string; className: string; recorded?: boolean; done?: (file: VideoMedia) => void; children: ReactNode }) {
  const { library, openPanel } = useEditor()
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input ref={input} type="file" multiple={!recorded} hidden accept={accept}
        onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ''; if (!files.length) return; if (from === 'media' && !done) openPanel('media'); library.send(files, { from, recorded, done }) }} />
      <button type="button" disabled={library.full} className={className} onClick={() => input.current?.click()}>{children}</button>
    </>
  )
}

/** Where to make room: in the library of the Media panel, or on the Aset page. `openLibrary` is null while the library is on screen. */
export function StorageNote({ openLibrary }: { openLibrary?: (() => void) | null }) {
  const t = useTranslations('video.media')
  const { library, openPanel } = useEditor()
  return library.full && (
    <Note tone="warn" icon={HardDrive} title={t('full')} text={t('fullHint')}>
      {openLibrary !== null && <button type="button" className={cx(SECONDARY, 'h-9')} onClick={openLibrary ?? (() => openPanel('media'))}>{t('openLibrary')}</button>}
      <Link href={STORAGE_CLEANUP_HREF} className={cx(SECONDARY, 'h-9')}>{t('openAset')}</Link>
    </Note>
  )
}

/** The uploads this panel started: percent while they go, the reason when one failed. */
export function UploadRows({ from }: { from: PanelId }) {
  const t = useTranslations('video')
  const { library } = useEditor()
  return library.sending.filter((one) => one.from === from).map((one) => (
    <div key={one.key} className={one.error ? ALERT : 'rounded-lg bg-zinc-100 px-3 py-2 text-sm text-ink'}>
      <p className="truncate font-medium">{one.name}</p>
      <p role={one.error ? 'alert' : undefined} className="text-xs tabular-nums">{one.error ? t(`errors.${one.error}`) : one.share < 1 ? t('media.uploading', { percent: Math.round(one.share * 100) }) : t('media.preparing')}</p>
    </div>
  ))
}
