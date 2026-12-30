'use client'

import { Check, Clock, LoaderCircle, Pause, Play, Search } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { errorCode, videoApi } from '@/lib/video/client'
import type { MusicTrack, VideoErrorCode, VideoMedia } from '@/lib/video/options'
import { clock, cx, FIELD, FOCUS, SECONDARY } from './controls'
import { useEditor } from './editor-context'

export type Label = keyof (typeof import('../../../../../messages/id/video.json'))['audioPanel']['labels']

/** The songs or sound effects everyone may use: read when their panel first opens, heard one at a time, never with the video. */
export function useShelf(role: 'music' | 'sfx') {
  const { panel, pause, playing, media: actions } = useEditor()
  const [tracks, setTracks] = useState<readonly MusicTrack[] | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [taking, setTaking] = useState<string | null>(null)
  const [heard, setHeard] = useState<string | null>(null)
  const sound = useRef<HTMLAudioElement>(null)
  const asked = useRef(false)
  const open = panel === role

  useEffect(() => {
    if (!open) return sound.current?.pause()
    if (asked.current) return
    asked.current = true
    videoApi<{ tracks: MusicTrack[] }>(role === 'sfx' ? 'music?kind=sfx' : 'music').then((found) => { setTracks(found.tracks); setError(null) }).catch((cause: unknown) => { asked.current = false; setError(errorCode(cause)) })
  }, [open, role])
  useEffect(() => { if (playing) sound.current?.pause() }, [playing])

  const listen = (id: string, url: string) => {
    const player = sound.current!
    if (heard === id) return player.pause()
    pause()
    player.src = url
    void player.play().then(() => setHeard(id), () => setHeard(null))
  }
  const put = (file: VideoMedia) => { sound.current?.pause(); actions.addAudio(file, role) }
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
  return { open, tracks, error, taking, heard, listen, put, take, player: <audio ref={sound} hidden onPause={() => setHeard(null)} onEnded={() => setHeard(null)} /> }
}

/** Those of a group, or while something is typed those with it in their name, whatever their group. */
export function found(tracks: readonly MusicTrack[], group: string, query: string): readonly MusicTrack[] {
  const wanted = query.trim().toLowerCase()
  if (wanted) return tracks.filter((track) => `${track.title} ${track.creator} ${track.other}`.toLowerCase().includes(wanted))
  return group === 'all' ? tracks : tracks.filter((track) => track.label === group)
}

export function Finder({ value, label, onChange }: { value: string; label: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search size={15} aria-hidden="true" className="absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-muted" />
      <input type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={label} aria-label={label} className={cx(FIELD, 'h-9 pl-8')} />
    </div>
  )
}

export function Song({ name, note, durationMs, used, heard, listen, verb, take, busy, disabled }: { name: string; note?: string; durationMs: number; used: boolean; heard: boolean; listen: (() => void) | null; verb: string; take: () => void; busy?: boolean; disabled?: boolean }) {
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
