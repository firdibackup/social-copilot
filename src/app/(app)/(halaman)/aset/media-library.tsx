'use client'

import { Check, Clapperboard, Film, Image as ImageIcon, LoaderCircle, Music, Play, Trash2, TriangleAlert, Upload, X } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import type { Library } from '@/components/use-video-library'
import { errorCode, plainUrl, videoApi } from '@/lib/video/client'
import { groupOf, type LibraryGroup } from '@/lib/video/library'
import { UPLOAD_LIMITS, uploadKind, type VideoErrorCode, type VideoMedia } from '@/lib/video/options'
import { DANGER_BUTTON, PRIMARY_BUTTON, SECONDARY_BUTTON } from './ui'

const ACCEPT = { video: 'video/mp4,video/quicktime,video/webm,.mkv', audio: 'audio/*' }
const ICONS = { video: Film, audio: Music, image: ImageIcon }

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`

/** The files of the video editor of one group: upload, look at or listen to, start a video with, delete. */
export function MediaLibrary({ library, group }: { library: Library; group: LibraryGroup }) {
  const t = useTranslations('assets.media')
  const errors = useTranslations('video.errors')
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [open, setOpen] = useState<VideoMedia | null>(null)
  const [busy, setBusy] = useState(false)
  // The library keeps its last error; another tab has nothing to do with it.
  const [refused, setRefused] = useState(false)
  const problem = refused ? library.error : null
  const files = library.files?.filter((file) => groupOf(file) === group) ?? []
  const selected = files.filter((file) => picked.has(file.id))
  // Pictures are uploaded with the photos for posts, which the editor lists too.
  const uploads = group === 'video' || group === 'audio' ? group : null
  const all = selected.length > 0 && selected.length === files.length
  const remove = async (gone: readonly VideoMedia[]) => {
    setBusy(true)
    const whole = await library.remove(gone)
    setRefused(!whole)
    if (whole) { setPicked(new Set()); setOpen(null) }
    setBusy(false)
    return whole
  }
  return (
    <div className="space-y-4">
      {uploads && <DropBox library={library} kind={uploads} />}
      {library.full && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{errors('storage')}</p>}
      {problem && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{errors(problem)}</p>}
      {library.sending.length > 0 && (
        <ul className="space-y-2">
          {library.sending.map((one) => (
            <li key={one.key} className="flex items-center gap-3 rounded-lg border border-hairline bg-paper px-3 py-2 text-sm">
              {one.error ? <TriangleAlert size={16} className="shrink-0 text-red-700" aria-hidden="true" /> : <LoaderCircle size={16} className="shrink-0 animate-spin text-accent motion-reduce:animate-none" aria-hidden="true" />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-ink">{one.name}</p>
                {one.error ? <p role="alert" className="text-xs text-red-700">{errors(one.error)}</p> : (
                  <>
                    <p className="text-xs text-ink-muted tabular-nums">{one.share < 1 ? t('sending', { percent: Math.round(one.share * 100) }) : t('preparing')}</p>
                    <span role="progressbar" aria-label={one.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(one.share * 100)} className="mt-1.5 block h-1 overflow-hidden rounded-full bg-zinc-200"><span className="block h-full bg-accent transition-[width]" style={{ width: `${one.share * 100}%` }} /></span>
                  </>
                )}
              </div>
              {one.error && <button type="button" aria-label={t('dismiss', { name: one.name })} onClick={() => library.dismiss(one.key)} className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink"><X size={16} aria-hidden="true" /></button>}
            </li>
          ))}
        </ul>
      )}
      {files.length === 0 ? uploads && <p className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-ink-muted">{t(`empty.${uploads}`)}</p> : (
        <>
          <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-2 text-sm text-ink-muted">
              <input type="checkbox" checked={all} ref={(input) => { if (input) input.indeterminate = selected.length > 0 && !all }} onChange={(event) => setPicked(new Set(event.target.checked ? files.map((file) => file.id) : []))} className="size-4 accent-teal-700" />
              {selected.length ? t('selected', { count: selected.length }) : t('selectAll', { count: files.length })}
            </label>
            {selected.length > 0 && <button type="button" disabled={busy} onClick={() => void remove(selected)} className={`${DANGER_BUTTON} min-h-9 py-1`}><Trash2 size={14} aria-hidden="true" />{t('delete')}</button>}
          </div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
            {files.map((file) => (
              <Tile key={file.id} file={file} checked={picked.has(file.id)} open={() => setOpen(file)}
                toggle={() => setPicked((before) => { const next = new Set(before); if (!next.delete(file.id)) next.add(file.id); return next })} />
            ))}
          </ul>
          {files.some((file) => ['link', 'commons', 'pexels', 'pixabay'].includes(file.origin)) && <p className="text-xs text-ink-muted">{t('swept')}</p>}
        </>
      )}
      {open && <Viewer key={open.id} file={open} busy={busy} problem={problem} remove={() => remove([open])} close={() => setOpen(null)} />}
    </div>
  )
}

/** Drop or pick files of one kind. */
function DropBox({ library, kind }: { library: Library; kind: 'video' | 'audio' }) {
  const t = useTranslations('assets.media')
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [wrong, setWrong] = useState(false)
  const send = (files: readonly File[]) => {
    const fit = files.filter((file) => uploadKind(file.name, file.type) === kind)
    setWrong(fit.length < files.length)
    if (fit.length) library.send(fit, { from: kind })
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    if (!library.full) send([...event.dataTransfer.files])
  }
  return (
    <section aria-label={t(`upload.${kind}`)} className="space-y-2">
      <div onDragOver={(event) => { event.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={drop}
        className={`flex flex-col gap-3 rounded-xl border-2 border-dashed p-4 transition-colors sm:flex-row sm:items-center ${over ? 'border-accent bg-accent-soft' : 'border-zinc-300 bg-zinc-50/60'}`}>
        <input ref={input} type="file" multiple hidden accept={ACCEPT[kind]} onChange={(event) => { const files = [...event.target.files ?? []]; event.target.value = ''; if (files.length) send(files) }} />
        <button type="button" disabled={library.full} onClick={() => input.current?.click()} className={`${PRIMARY_BUTTON} shrink-0`}><Upload size={16} aria-hidden="true" />{t(`upload.${kind}`)}</button>
        <p className="text-sm text-ink-muted">{t(`limits.${kind}`, { megabytes: UPLOAD_LIMITS[kind].bytes / 1024 / 1024, minutes: UPLOAD_LIMITS[kind].ms / 60_000 })}</p>
      </div>
      {wrong && <p role="alert" className="text-sm text-red-700">{t(`wrong.${kind}`)}</p>}
    </section>
  )
}

function useNameOf() {
  const t = useTranslations('assets.media')
  return (file: VideoMedia) => file.title || t(`unnamed.${groupOf(file)}`)
}

function Tile({ file, checked, toggle, open }: { file: VideoMedia; checked: boolean; toggle: () => void; open: () => void }) {
  const t = useTranslations('assets.media')
  const errors = useTranslations('video.errors')
  const name = useNameOf()(file)
  const Icon = ICONS[file.kind]
  const picture = file.posterUrl ?? (file.kind === 'image' ? file.url : null)
  const ready = file.status === 'ready'
  return (
    <li className="min-w-0">
      <div className={`group/tile relative overflow-hidden rounded-lg bg-zinc-100 ring-2 transition-shadow ${checked ? 'ring-accent' : 'ring-transparent'}`}>
        <button type="button" disabled={!ready} onClick={open} aria-label={t('open', { name })} className="relative flex aspect-square w-full items-center justify-center text-ink-muted focus-visible:outline-2 focus-visible:outline-accent">
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour, already small */}
          {picture ? <img src={plainUrl(picture)} alt="" loading="lazy" decoding="async" className="size-full object-cover" /> : !(ready && file.kind !== 'image') && <Icon size={32} aria-hidden="true" />}
          {ready && file.kind !== 'image' && <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center"><span className="flex size-10 items-center justify-center rounded-full bg-zinc-950/60 text-white transition-transform group-hover/tile:scale-110"><Play size={18} fill="currentColor" className="ml-0.5" /></span></span>}
          {file.durationMs > 0 && <span className="absolute right-2 bottom-2 rounded bg-zinc-950/75 px-1.5 py-0.5 text-xs font-medium text-white tabular-nums">{clock(file.durationMs)}</span>}
          {!ready && (
            <span role="status" className={`absolute inset-0 flex flex-col items-center justify-center gap-2 bg-paper/90 p-2 text-center text-xs ${file.status === 'failed' ? 'text-red-700' : 'text-ink'}`}>
              {file.status === 'failed' ? <><TriangleAlert size={18} aria-hidden="true" />{errors(file.error ?? 'server')}</> : <><LoaderCircle size={18} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('preparing')}</>}
            </span>
          )}
        </button>
        <label className={`absolute top-2 left-2 flex size-7 cursor-pointer items-center justify-center rounded-md border transition-colors ${checked ? 'border-accent bg-accent text-white' : 'border-white/80 bg-zinc-950/30 text-transparent sm:opacity-0 sm:group-hover/tile:opacity-100 has-focus-visible:opacity-100'}`}>
          <input type="checkbox" checked={checked} onChange={toggle} className="sr-only" />
          <Check size={16} aria-hidden="true" />
          <span className="sr-only">{t('pick', { name })}</span>
        </label>
      </div>
      <p title={name} className="mt-1.5 truncate text-xs font-medium text-ink">{name}</p>
      {file.credit && <p title={file.credit} className="truncate text-xs text-ink-muted">{file.credit}</p>}
    </li>
  )
}

function Viewer({ file, busy, problem, remove, close }: { file: VideoMedia; busy: boolean; problem: VideoErrorCode | null; remove: () => Promise<boolean>; close: () => void }) {
  const t = useTranslations('assets.media')
  const errors = useTranslations('video.errors')
  const router = useRouter()
  const name = useNameOf()(file)
  const dialog = useRef<HTMLDialogElement>(null)
  const [url, setUrl] = useState(file.url)
  const [renewed, setRenewed] = useState(false)
  const [starting, setStarting] = useState(false)
  const [failure, setError] = useState<VideoErrorCode | null>(null)
  const [kept, setKept] = useState(false)
  const error = failure ?? (kept ? problem : null)
  useEffect(() => { dialog.current?.showModal() }, [])
  // The links hold for an hour, and this page may have been open for longer.
  const renew = () => {
    if (renewed) return
    setRenewed(true)
    videoApi<{ media: VideoMedia[] }>(`media?ids=${file.id}`).then(({ media: [now] }) => { if (now) setUrl(now.url) }, (cause: unknown) => setError(errorCode(cause)))
  }
  const start = async () => {
    setStarting(true)
    setError(null)
    try {
      const { id } = await videoApi<{ id: string }>('projects', { method: 'POST', body: { title: file.title, media: file.id } })
      router.push(`/video/${id}`)
    } catch (cause) {
      setError(errorCode(cause))
      setStarting(false)
    }
  }
  const source = url ? plainUrl(url) : undefined
  return (
    <dialog ref={dialog} aria-labelledby="media-judul" onClose={close} onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(40rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]">
      <div className="space-y-4 p-4 sm:p-5">
        <header className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <h2 id="media-judul" className="text-base font-semibold break-words text-ink">{name}</h2>
            <p className="text-xs text-ink-muted tabular-nums">{[file.durationMs > 0 && clock(file.durationMs), file.width > 0 && `${file.width} × ${file.height}`].filter(Boolean).join(' · ')}</p>
          </div>
          <button type="button" aria-label={t('close')} onClick={() => dialog.current?.close()} className="-mt-1 -mr-1 inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-zinc-100 hover:text-ink"><X size={18} aria-hidden="true" /></button>
        </header>
        {file.kind === 'video' && <video key={source} src={source} poster={file.posterUrl ? plainUrl(file.posterUrl) : undefined} controls playsInline preload="metadata" onError={renew} className="mx-auto max-h-[55dvh] w-full rounded-lg bg-black" />}
        {file.kind === 'audio' && <audio key={source} src={source} controls preload="metadata" onError={renew} className="w-full" />}
        {/* eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour, already small */}
        {file.kind === 'image' && <img key={source} src={source} alt={name} onError={renew} className="mx-auto max-h-[55dvh] rounded-lg bg-zinc-100 object-contain" />}
        {file.credit && <p className="text-xs text-ink-muted">{/^https?:/.test(file.sourceUrl) ? <a href={file.sourceUrl} target="_blank" rel="noreferrer" className="underline hover:text-ink">{file.credit}</a> : file.credit}</p>}
        {error && <p role="alert" className="text-sm text-red-700">{errors(error)}</p>}
        <footer className="flex flex-wrap gap-2">
          <button type="button" disabled={starting || busy} onClick={() => void start()} className={PRIMARY_BUTTON}>{starting ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Clapperboard size={16} aria-hidden="true" />}{t('start')}</button>
          <button type="button" disabled={starting || busy} onClick={() => { setKept(false); void remove().then((gone) => setKept(!gone)) }} className={DANGER_BUTTON}><Trash2 size={16} aria-hidden="true" />{t('delete')}</button>
          <button type="button" onClick={() => dialog.current?.close()} className={`${SECONDARY_BUTTON} ml-auto`}>{t('close')}</button>
        </footer>
      </div>
    </dialog>
  )
}
