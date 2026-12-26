'use client'

import { Film, Image as ImageIcon, Layers, Music, Paintbrush, Replace, Trash2, Upload, Volume2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { showStorageFullDialog } from '@/components/storage-full'
import { errorCode, followJob, followMedia, plainUrl, uploadVideoFile, videoApi } from '@/lib/video/client'
import type { MediaHit, VideoErrorCode, VideoJob, VideoMedia } from '@/lib/video/options'
import { ALERT, cx, FIELD, FOCUS, IconButton, Segmented, SECONDARY, clock } from './controls'
import { useEditor } from './editor-context'

type Tab = 'mine' | 'aset' | 'search' | 'link'
export interface MediaActions {
  addClip: (file: VideoMedia) => void
  addOverlay: (file: VideoMedia) => void
  addAudio: (file: VideoMedia, role: 'music' | 'sfx') => void
  addColor: () => void
  /** Null while the selected thing can't take a file. */
  replace: ((file: VideoMedia) => void) | null
}

/** Files to put in the video: the owner's own, the Aset photos, Wikimedia Commons, or a link. */
export function MediaPanel() {
  const { media: actions } = useEditor()
  const t = useTranslations('video')
  const [tab, setTab] = useState<Tab>('mine')
  const [library, setLibrary] = useState<Record<'mine' | 'aset', VideoMedia[] | null>>({ mine: null, aset: null })
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const list = tab === 'mine' || tab === 'aset' ? tab : null
  const missing = list !== null && library[list] === null

  useEffect(() => {
    if (!missing || !list) return
    const leave = new AbortController()
    videoApi<{ media: VideoMedia[] }>(list === 'aset' ? 'media?dari=aset' : 'media', { signal: leave.signal })
      .then(({ media }) => setLibrary((before) => ({ ...before, [list]: media })))
      .catch((cause: unknown) => { if (!leave.signal.aborted) setError(errorCode(cause)) })
    return () => leave.abort()
  }, [missing, list])

  const arrived = (file: VideoMedia) => setLibrary((before) => ({ ...before, mine: before.mine && [file, ...before.mine.filter((one) => one.id !== file.id)] }))
  const remove = async (file: VideoMedia) => {
    if (!await confirmDialog({ title: `${t('media.remove')}: ${file.title || t('media.unnamed')}?`, confirmLabel: t('media.remove'), tone: 'danger' })) return
    setError(null)
    try {
      await videoApi(`media/${file.id}`, { method: 'DELETE' })
      setLibrary((before) => ({ ...before, mine: before.mine && before.mine.filter((one) => one.id !== file.id) }))
    } catch (cause) {
      setError(errorCode(cause))
    }
  }

  return (
    <div className="space-y-4 p-4">
      <Segmented label={t('panels.media')} value={tab} options={(['mine', 'aset', 'search', 'link'] as const).map((key) => [key, t(`media.${key}`)] as const)} onChange={(next) => { setError(null); setTab(next) }} />
      <div hidden={tab !== 'mine'}><Uploads arrived={arrived} /></div>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      {list && (
        <>
          <button type="button" className={cx(SECONDARY, 'w-full')} onClick={actions.addColor}><Paintbrush size={16} aria-hidden="true" />{t('media.addColor')}</button>
          {library[list] === null ? !error && <p role="status" className="text-sm text-ink-muted">{t('editor.loading')}</p>
            : library[list].length === 0 ? <p className="text-sm text-ink-muted">{t(list === 'aset' ? 'media.asetEmpty' : 'media.empty')}</p>
              : <ul className="grid grid-cols-2 gap-2">{library[list].map((file) => <FileCard key={file.id} file={file} actions={actions} remove={list === 'mine' ? () => void remove(file) : null} />)}</ul>}
        </>
      )}
      <div hidden={tab !== 'search'}><Search arrived={arrived} add={actions.addClip} /></div>
      <div hidden={tab !== 'link'}><LinkForm arrived={arrived} /></div>
    </div>
  )
}

function FileCard({ file, actions, remove }: { file: VideoMedia; actions: MediaActions; remove: (() => void) | null }) {
  const t = useTranslations('video')
  const name = file.title || t('media.unnamed')
  const ready = file.status === 'ready'
  const sound = file.kind === 'audio'
  const picture = file.posterUrl ?? (file.kind === 'image' ? file.url : null)
  const Icon = sound ? Music : file.kind === 'video' ? Film : ImageIcon
  return (
    <li className="overflow-hidden rounded-lg border border-hairline bg-white">
      <button type="button" disabled={!ready} title={name} aria-label={sound ? `${t('media.addMusic')}: ${name}` : t('media.addClip', { name })} onClick={() => sound ? actions.addAudio(file, 'music') : actions.addClip(file)}
        className={cx('relative flex aspect-square w-full items-center justify-center overflow-hidden bg-zinc-100 text-ink-muted', FOCUS)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a signed Storage link of one hour, already small */}
        {picture ? <img src={plainUrl(picture)} alt="" loading="lazy" className="size-full object-cover" /> : <Icon size={28} aria-hidden="true" />}
        {file.durationMs > 0 && <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-xs text-white tabular-nums">{clock(file.durationMs)}</span>}
        {!ready && <span className="absolute inset-0 flex items-center justify-center bg-white/85 p-2 text-xs text-ink">{file.status === 'failed' ? t(`errors.${file.error ?? 'server'}`) : t('media.preparing')}</span>}
      </button>
      <div className="flex items-center">
        <p className="min-w-0 flex-1 truncate px-2 text-xs text-ink">{name}</p>
        {ready && !sound && actions.replace && <IconButton icon={Replace} label={t('media.replace')} onClick={() => actions.replace?.(file)} />}
        {ready && !sound && <IconButton icon={Layers} label={t('media.addOverlay')} onClick={() => actions.addOverlay(file)} />}
        {ready && sound && <IconButton icon={Volume2} label={t('media.addSfx')} onClick={() => actions.addAudio(file, 'sfx')} />}
        {remove && <IconButton icon={Trash2} label={t('media.remove')} onClick={remove} />}
      </div>
    </li>
  )
}

interface Sending { key: number; name: string; share: number; error: VideoErrorCode | null }
function Uploads({ arrived }: { arrived: (file: VideoMedia) => void }) {
  const t = useTranslations('video')
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [sending, setSending] = useState<Sending[]>([])
  const count = useRef(0)
  const change = (key: number, next: Partial<Sending>) => setSending((before) => before.map((one) => one.key === key ? { ...one, ...next } : one))
  const send = async (files: File[]) => {
    const rows = files.map((file) => ({ file, key: ++count.current }))
    setSending((before) => [...before.filter((one) => !one.error), ...rows.map(({ file, key }) => ({ key, name: file.name, share: 0, error: null }))])
    // One at a time: a phone's upload speed is shared anyway, and the worker prepares them one by one.
    for (const { file, key } of rows) {
      try {
        const id = await uploadVideoFile(file, { onProgress: (share) => change(key, { share }) })
        change(key, { share: 1 })
        arrived(await followMedia(id))
        setSending((before) => before.filter((one) => one.key !== key))
      } catch (cause) {
        const error = errorCode(cause)
        change(key, { error })
        if (error === 'storage') void showStorageFullDialog(router.push)
      }
    }
  }
  return (
    <div className="space-y-2">
      <input ref={input} type="file" multiple hidden accept="video/mp4,video/quicktime,video/webm,.mkv,audio/*,image/jpeg,image/png,image/webp,image/avif"
        onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) void send(files) }} />
      <button type="button" className={cx(SECONDARY, 'w-full')} onClick={() => input.current?.click()}><Upload size={16} aria-hidden="true" />{t('media.upload')}</button>
      {sending.map((one) => (
        <div key={one.key} className={one.error ? ALERT : 'text-sm text-ink'}>
          <p className="truncate font-medium">{one.name}</p>
          <p role={one.error ? 'alert' : 'status'}>{one.error ? t(`errors.${one.error}`) : one.share < 1 ? t('media.uploading', { percent: Math.round(one.share * 100) }) : t('media.preparing')}</p>
        </div>
      ))}
    </div>
  )
}

/** Starts an import and follows it until its file is ready. */
async function fetchFile(body: unknown, onProgress: (job: VideoJob) => void): Promise<VideoMedia> {
  const { id, jobId } = await videoApi<{ id: string; jobId: string }>('import', { method: 'POST', body })
  await followJob(jobId, onProgress)
  return followMedia(id)
}

function Search({ arrived, add }: { arrived: (file: VideoMedia) => void; add: (file: VideoMedia) => void }) {
  const t = useTranslations('video')
  const id = useId()
  const [kind, setKind] = useState<'video' | 'image'>('video')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<MediaHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [fetching, setFetching] = useState<Record<string, VideoJob | null>>({})
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const find = async (event: FormEvent) => {
    event.preventDefault()
    if (!query.trim()) return
    setSearching(true)
    setError(null)
    try {
      setHits((await videoApi<{ hits: MediaHit[] }>(`search?${new URLSearchParams({ q: query.trim(), jenis: kind })}`)).hits)
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setSearching(false)
    }
  }
  const take = async (hit: MediaHit) => {
    setError(null)
    setFetching((before) => ({ ...before, [hit.key]: null }))
    try {
      const file = await fetchFile({ hit }, (job) => setFetching((before) => ({ ...before, [hit.key]: job })))
      arrived(file)
      add(file)
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setFetching((before) => Object.fromEntries(Object.entries(before).filter(([key]) => key !== hit.key)))
    }
  }
  return (
    <div className="space-y-3">
      <form onSubmit={find} className="space-y-2">
        <Segmented label={t('media.search')} value={kind} options={[['video', t('media.videos')], ['image', t('media.photos')]]} onChange={setKind} />
        <label htmlFor={id} className="block text-xs text-ink-muted">{t('media.searchLabel')}</label>
        <div className="flex gap-2">
          <input id={id} type="search" maxLength={100} value={query} onChange={(event) => setQuery(event.target.value)} className={cx(FIELD, 'h-10')} />
          <button type="submit" disabled={searching} className={SECONDARY}>{t('media.find')}</button>
        </div>
        <p className="text-xs text-ink-muted">{t('media.searchHint')}</p>
      </form>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      {hits?.length === 0 && <p role="status" className="text-sm text-ink-muted">{t('media.none')}</p>}
      <ul className="grid grid-cols-2 gap-2">
        {hits?.map((hit) => {
          const job = fetching[hit.key]
          const busy = hit.key in fetching
          return (
            <li key={hit.key} className="overflow-hidden rounded-lg border border-hairline">
              <button type="button" disabled={busy} title={hit.title} aria-label={t('media.addClip', { name: hit.title })} onClick={() => void take(hit)} className={cx('relative block aspect-square w-full overflow-hidden bg-zinc-100', FOCUS)}>
                {/* eslint-disable-next-line @next/next/no-img-element -- the provider's own thumbnail */}
                <img src={hit.thumbUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />
                {hit.durationMs > 0 && <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-xs text-white tabular-nums">{clock(hit.durationMs)}</span>}
                {busy && <span role="status" className="absolute inset-0 flex items-center justify-center bg-white/85 p-2 text-xs text-ink">{t('media.fetching', { step: t(`steps.${job?.step || 'waiting'}`), percent: job?.progress ?? 0 })}</span>}
              </button>
              <a href={hit.pageUrl} target="_blank" rel="noreferrer" className={cx('block truncate px-2 py-1.5 text-xs text-ink-muted underline', FOCUS)}>{[hit.author, hit.license].filter(Boolean).join(' · ')}</a>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function LinkForm({ arrived }: { arrived: (file: VideoMedia) => void }) {
  const t = useTranslations('video')
  const id = useId()
  const [url, setUrl] = useState('')
  const [start, setStart] = useState('0')
  const [rights, setRights] = useState(false)
  const [job, setJob] = useState<VideoJob | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const fetchLink = async (event: FormEvent) => {
    event.preventDefault()
    if (!rights) return setError('rights_missing')
    setError(null)
    setJob(null)
    setState('busy')
    try {
      arrived(await fetchFile({ url: url.trim(), rights: true, startMs: Math.max(0, Math.round((Number(start) || 0) * 1000)) }, setJob))
      setState('done')
      setUrl('')
      setRights(false)
    } catch (cause) {
      setState('idle')
      setError(errorCode(cause))
    }
  }
  return (
    <form onSubmit={fetchLink} className="space-y-3">
      <div>
        <label htmlFor={id} className="mb-1 block text-xs text-ink-muted">{t('media.linkLabel')}</label>
        <input id={id} type="url" required value={url} placeholder="https://" onChange={(event) => { setUrl(event.target.value); setRights(false) }} className={cx(FIELD, 'h-10')} />
      </div>
      <div>
        <label htmlFor={`${id}-start`} className="mb-1 block text-xs text-ink-muted">{t('media.linkStart')}</label>
        <input id={`${id}-start`} type="number" min={0} step={1} value={start} onChange={(event) => setStart(event.target.value)} className={cx(FIELD, 'h-10')} />
      </div>
      <label className="flex min-h-10 items-center gap-2 text-sm text-ink"><input type="checkbox" checked={rights} onChange={(event) => setRights(event.target.checked)} className="size-4 accent-accent" />{t('media.rights')}</label>
      <p className="text-xs text-ink-muted">{t('media.linkHint')}</p>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      {state !== 'idle' && <p role="status" className="text-sm text-ink">{state === 'done' ? t('media.done') : t('media.fetching', { step: t(`steps.${job?.step || 'waiting'}`), percent: job?.progress ?? 0 })}</p>}
      <button type="submit" disabled={state === 'busy'} className={cx(SECONDARY, 'w-full')}>{t('media.fetch')}</button>
    </form>
  )
}
