'use client'

import { Check, Clock, LoaderCircle, Music, Pause, Play, Upload } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { errorCode, videoApi } from '@/lib/video/client'
import { musicRoom } from '@/lib/video/compose'
import { musicTitle, type MusicTrack, type VideoErrorCode, type VideoMedia } from '@/lib/video/options'
import { ALERT, Chips, clock, cx, FOCUS, Note, PRIMARY, SECONDARY, Segmented } from './controls'
import { useEditor } from './editor-context'
import { useStock } from './stock'
import { StorageNote, UploadButton, UploadRows } from './uploads'

type Label = keyof (typeof import('../../../../../messages/id/video.json'))['audioPanel']['labels']
type Group = keyof (typeof import('../../../../../messages/id/video.json'))['stock']['groups']

/** The owner's own songs, the free library (SPEK-UI 8.8), and our own sound effects for who may use them. */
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
  const stock = useStock()
  const [tab, setTab] = useState<'music' | 'sfx'>('music')

  useEffect(() => {
    if (!open) return sound.current?.pause()
    load('mine')
    if (asked.current) return
    asked.current = true
    videoApi<{ tracks: MusicTrack[] }>('music').then((found) => { setTracks(found.tracks); setError(null) }).catch((cause: unknown) => { asked.current = false; setError(errorCode(cause)) })
  }, [open, load])
  // The video and a preview are never heard together.
  useEffect(() => { if (playing) sound.current?.pause() }, [playing])

  const listen: Listen = (id, url) => {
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
      {stock.open && <Segmented label={t('stock.kind')} value={tab} options={[['music', t('stock.music')], ['sfx', t('stock.sfx')]]} onChange={(next) => { sound.current?.pause(); setTab(next) }} />}
      {tab === 'sfx' ? <Effects heard={heard} listen={listen} added={() => sound.current?.pause()} /> : <>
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
      </>}
    </div>
  )
}

type Listen = (id: string, url: string) => void

/** The sound effects of our own library, a group at a time; one is put at the playhead. */
function Effects({ heard, listen, added }: { heard: string | null; listen: Listen; added: () => void }) {
  const t = useTranslations('video')
  const { doc, files, panel, media: actions } = useEditor()
  const { items, load, taking, take, error } = useStock()
  const [picked, setPicked] = useState<string | null>(null)
  useEffect(() => { if (panel === 'music') load() }, [panel, load])
  const sounds = items?.filter((item) => item.kind === 'audio') ?? []
  const groups = [...new Set(sounds.map((item) => item.group))]
  const group = picked ?? groups[0]
  const used = new Set(doc.audio.flatMap((item) => files[item.assetId]?.origin === 'stock' ? [files[item.assetId].title] : []))
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-muted">{t('stock.sfxHint')}</p>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      {items === null && !error && <p role="status" className="text-sm text-ink-muted">{t('editor.loading')}</p>}
      {groups.length > 0 && <Chips label={t('stock.group')} value={group} options={groups.map((key) => [key, t(`stock.groups.${key as Group}`)] as const)} onChange={setPicked} />}
      <ul className="space-y-2">
        {sounds.filter((item) => item.group === group).map((item) => (
          <Song key={item.id} name={item.title} durationMs={item.durationMs} used={used.has(item.title)} heard={heard === item.id} listen={item.previewUrl ? () => listen(item.id, item.previewUrl!) : null}
            verb={t('stock.add')} take={() => void take(item, (file) => { added(); actions.addAudio(file, 'sfx') })} busy={taking === item.id} disabled={taking !== null} />
        ))}
      </ul>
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
        <span className="flex items-center gap-1 text-xs text-ink-muted tabular-nums">{used && <span className="flex shrink-0 items-center gap-0.5 font-semibold text-accent-deep"><Check size={13} aria-hidden="true" />{t('used')}</span>}{!used && <Clock size={12} className="shrink-0" aria-hidden="true" />}{clock(durationMs, durationMs < 10_000)}{note && <span className="truncate">· {note}</span>}</span>
      </span>
      <button type="button" disabled={disabled} aria-label={`${verb}: ${name}`} onClick={take} className={cx(SECONDARY, 'h-9 px-2.5 text-xs')}>{busy ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : verb}</button>
    </li>
  )
}
