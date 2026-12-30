'use client'

import { Music, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import { musicRoom } from '@/lib/video/compose'
import { musicTitle } from '@/lib/video/options'
import { ALERT, cx, Note, PRIMARY, Select } from './controls'
import { useEditor } from './editor-context'
import { Finder, found, Song, useShelf, type Label } from './shelf'
import { StorageNote, UploadButton, UploadRows } from './uploads'

/** The owner's own songs and the free library (SPEK-UI 8.8). */
export function MusicPanel() {
  const t = useTranslations('video')
  const { doc, files, library } = useEditor()
  const { load } = library
  const { open, tracks, error, taking, heard, listen, put, take, player } = useShelf('music')
  const [mood, setMood] = useState('all')
  const [query, setQuery] = useState('')
  useEffect(() => { if (open) load('mine') }, [open, load])

  const verb = t(({ none: 'musicPanel.use', part: 'musicPanel.useAfter', full: 'musicPanel.swap' } as const)[musicRoom(doc).state])
  const used = new Set(doc.audio.flatMap((item) => item.role === 'music' ? [item.assetId] : []))
  // The library lists tracks, the video holds the account's own row of one.
  const usedTracks = new Set([...used].flatMap((id) => files[id]?.origin === 'music' ? [files[id].title] : []))
  const own = library.mine?.filter((file) => file.kind === 'audio' && file.origin === 'upload' && file.status === 'ready') ?? []
  return (
    <div className="space-y-5 px-4 pb-6">
      {player}
      <div className="space-y-3">
        <UploadButton from="music" accept="audio/*" className={cx(PRIMARY, 'w-full')}><Upload size={16} aria-hidden="true" />{t('musicPanel.upload')}</UploadButton>
        <UploadRows from="music" />
        <StorageNote />
      </div>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      {own.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-ink">{t('musicPanel.own')}</h3>
          <ul className="space-y-2">{own.map((file) => <Song key={file.id} name={file.title || t('media.unnamed')} durationMs={file.durationMs} used={used.has(file.id)} heard={heard === file.id} listen={file.url ? () => listen(file.id, file.url!) : null} verb={verb} take={() => put(file)} />)}</ul>
        </section>
      )}
      <Note icon={Music} title={t('musicPanel.rights')} text={t('musicPanel.rightsHint')} />
      <section className="space-y-2">
        <h3 className="text-[13px] font-semibold text-ink">{t('musicPanel.library')}</h3>
        <p className="text-xs text-ink-muted">{t('musicPanel.libraryHint')}</p>
        {tracks && (
          <div className="grid grid-cols-2 items-end gap-2">
            <Finder label={t('musicPanel.search')} value={query} onChange={setQuery} />
            <Select label={t('musicPanel.mood')} value={mood} options={[['all', t('musicPanel.all')], ...[...new Set(tracks.map((track) => track.label))].map((key) => [key, t(`audioPanel.labels.${key as Label}`)] as const)]} onChange={(next) => { setQuery(''); setMood(next) }} />
          </div>
        )}
        {tracks === null && !error && <p role="status" className="text-sm text-ink-muted">{t('editor.loading')}</p>}
        <ul className="space-y-2">
          {found(tracks ?? [], mood, query).map((track) => (
            <Song key={track.id} name={track.title} note={t(`audioPanel.labels.${track.label as Label}`)} durationMs={track.durationMs} used={usedTracks.has(musicTitle(track))} heard={heard === track.id} listen={track.previewUrl ? () => listen(track.id, track.previewUrl!) : null}
              verb={verb} take={() => void take(track)} busy={taking === track.id} disabled={taking !== null} />
          ))}
        </ul>
        {tracks && !found(tracks, mood, query).length && <p role="status" className="text-sm text-ink-muted">{t('musicPanel.nothing')}</p>}
      </section>
    </div>
  )
}
