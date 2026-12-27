'use client'

import { Check, Clock, LoaderCircle, Music, Pause, Play, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { errorCode, videoApi } from '@/lib/video/client'
import { musicRoom } from '@/lib/video/compose'
import { musicTitle, type MusicTrack, type VideoErrorCode, type VideoMedia } from '@/lib/video/options'
import { ALERT, clock, cx, FOCUS, Note, PRIMARY, SECONDARY } from './controls'
import { useEditor } from './editor-context'
import { StorageNote, UploadButton, UploadRows } from './uploads'

type Label = keyof (typeof import('../../../../../messages/id/video.json'))['audioPanel']['labels']

/** The owner's own songs and the free library (SPEK-UI 8.8). */
export function MusicPanel() {
  const t = useTranslations('video')
  const { doc, files, panel, pause, playing, library, media: actions } = useEditor()
  const { load } = library
  const [tracks, setTracks] = useState<readonly MusicTrack[] | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [taking, setTaking] = useState<string | null>(null)
  const [heard, setHeard] = useState<string | null>(null)
  const sound = useRef<HTMLAudioElement>(null)
  const asked = useRef(false)
  const open = panel === 'music'

  useEffect(() => {
    if (!open) return sound.current?.pause()
    load('mine')
    if (asked.current) return
    asked.current = true
    videoApi<{ tracks: MusicTrack[] }>('music').then((found) => { setTracks(found.tracks); setError(null) }).catch((cause: unknown) => { asked.current = false; setError(errorCode(cause)) })
  }, [open, load])
  // The video and a preview are never heard together.
  useEffect(() => { if (playing) sound.current?.pause() }, [playing])

  const listen = (id: string, url: string) => {
    const player = sound.current!
    if (heard === id) return player.pause()
    pause()
    player.src = url
    void player.play().then(() => setHeard(id), () => setHeard(null))
  }
  const put = (file: VideoMedia) => { sound.current?.pause(); actions.addAudio(file, 'music') }
  const take = async (track: MusicTrack) => {
    setError(null)
    setTaking(track.id)
    try {
      put((await videoApi<{ media: VideoMedia }>('music', { method: 'POST', body: { id: track.id } })).media)
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setTaking(null)
    }
  }

  const verb = t(({ none: 'musicPanel.use', part: 'musicPanel.useAfter', full: 'musicPanel.swap' } as const)[musicRoom(doc).state])
  const used = new Set(doc.audio.flatMap((item) => item.role === 'music' ? [item.assetId] : []))
  // The library lists tracks, the video holds the account's own row of one.
  const usedTracks = new Set([...used].flatMap((id) => files[id]?.origin === 'music' ? [files[id].title] : []))
  const own = library.mine?.filter((file) => file.kind === 'audio' && file.origin === 'upload' && file.status === 'ready') ?? []
  return (
    <div className="space-y-5 px-4 pb-6">
      <audio ref={sound} hidden onPause={() => setHeard(null)} onEnded={() => setHeard(null)} />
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
        {tracks === null && !error && <p role="status" className="text-sm text-ink-muted">{t('editor.loading')}</p>}
        <ul className="space-y-2">
          {tracks?.map((track) => (
            <Song key={track.id} name={track.title} note={t(`audioPanel.labels.${track.label as Label}`)} durationMs={track.durationMs} used={usedTracks.has(musicTitle(track))} heard={heard === track.id} listen={track.previewUrl ? () => listen(track.id, track.previewUrl!) : null}
              verb={verb} take={() => void take(track)} busy={taking === track.id} disabled={taking !== null} />
          ))}
        </ul>
      </section>
    </div>
  )
}

function Song({ name, note, durationMs, used, heard, listen, verb, take, busy, disabled }: { name: string; note?: string; durationMs: number; used: boolean; heard: boolean; listen: (() => void) | null; verb: string; take: () => void; busy?: boolean; disabled?: boolean }) {
  const t = useTranslations('video.musicPanel')
  const Icon = heard ? Pause : Play
  return (
    <li className={cx('flex items-center gap-2.5 rounded-lg border p-2', used ? 'border-accent bg-accent-soft/40' : 'border-hairline')}>
      <button type="button" disabled={!listen} aria-label={t(heard ? 'stop' : 'listen', { name })} onClick={listen ?? undefined}
        className={cx('flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#d6ebff] text-[#124a7a] hover:bg-[#c2e0fd] disabled:opacity-50', FOCUS)}><Icon size={17} aria-hidden="true" /></button>
      <span className="min-w-0 flex-1">
        <span title={name} className="block truncate text-sm font-medium text-ink">{name}</span>
        <span className="flex items-center gap-1 text-xs text-ink-muted tabular-nums">{used && <span className="flex shrink-0 items-center gap-0.5 font-semibold text-accent-deep"><Check size={13} aria-hidden="true" />{t('used')} ·</span>}<Clock size={12} className="shrink-0" aria-hidden="true" />{clock(durationMs)}{note && <span className="truncate">· {note}</span>}</span>
      </span>
      <button type="button" disabled={disabled} aria-label={`${verb}: ${name}`} onClick={take} className={cx(SECONDARY, 'h-9 px-2.5 text-xs')}>{busy ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : verb}</button>
    </li>
  )
}
