'use client'

import { Ban, Coins, EllipsisVertical, Film, Image as ImageIcon, Link2, LoaderCircle, Music, Paintbrush, Search as SearchIcon, Sparkles, Upload, X } from 'lucide-react'
import { FacebookIcon, InstagramIcon, PinterestIcon, TikTokIcon, VimeoIcon, XIcon, YouTubeIcon } from '@/components/platform-icons'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { showUpgradeDialog, UPGRADE_HREF } from '@/components/upgrade-dialog'
import { UploadPreview } from '@/components/upload-preview'
import type { Sending } from '@/components/use-video-library'
import { errorCode, followJob, followMedia, plainUrl, videoApi } from '@/lib/video/client'
import { groupOf } from '@/lib/video/library'
import { IMAGE_PROMPT_MAX, type MediaHit, type VideoErrorCode, type VideoJob, type VideoMedia } from '@/lib/video/options'
import { ALERT, Chips, clock, cx, FIELD, FOCUS, IconButton, Note, PRIMARY, SECONDARY, Sided } from './controls'
import { DRAGGED_FILE } from './drop-zone'
import { useEditor } from './editor-context'
import { LibraryChips, type Shown } from './library-chips'
import { useStock } from './stock'
import { ContextMenu, type MenuEntry } from './timeline-menu'
import { StorageNote, UploadButton } from './uploads'

export interface MediaActions {
  /** Without a moment: after the clip at the playhead. */
  addClip: (file: VideoMedia, atMs?: number) => void
  addOverlay: (file: VideoMedia, atMs?: number) => void
  /** Music without a moment follows the song before it, or takes its place when the video is full of music. */
  addAudio: (file: VideoMedia, role: 'music' | 'sfx', atMs?: number) => void
  addColor: () => void
  /** Null while the selected thing can't take a file. */
  replace: ((file: VideoMedia) => void) | null
}

interface ImagePrice { cost: number; left: number; trial: boolean }

const TABS = ['library', 'backgrounds', 'search', 'link', 'ai'] as const
export const ACCEPT = 'video/mp4,video/quicktime,video/webm,.mkv,audio/*,image/jpeg,image/png,image/webp,image/avif'
const GRID = 'grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-2.5 gap-y-3'

/** Files to put in the video: the library of the Aset page, our backgrounds, Wikimedia Commons, a link, or one the AI draws (SPEK-UI 8.2). */
export function MediaPanel() {
  const t = useTranslations('video.media')
  const { open } = useStock()
  const { library } = useEditor()
  const [tab, setTab] = useState<(typeof TABS)[number]>('library')
  const [shown, setShown] = useState<Shown>('all')
  // Whatever started an upload (the button, a drop, the menu, Audio), the library opens with it in front.
  const newest = library.sending.findLast((one) => one.from === 'media')?.key ?? 0
  const [seen, setSeen] = useState(newest)
  if (newest > seen) {
    setSeen(newest)
    setTab('library')
    setShown('all')
  }
  return (
    <Sided label={t('source')} value={tab} options={TABS.filter((key) => open || key !== 'backgrounds').map((key) => [key, t(key)] as const)} onChange={setTab}>
      <UploadButton from="media" accept={ACCEPT} className={cx(PRIMARY, 'w-full')}><Upload size={16} aria-hidden="true" />{t('upload')}</UploadButton>
      <StorageNote openLibrary={tab === 'library' ? null : () => setTab('library')} />
      {tab === 'library' && <Files shown={shown} setShown={setShown} />}
      {tab === 'backgrounds' && <Backgrounds />}
      {/* These stay: what was typed, and a file still being fetched. */}
      <div hidden={tab !== 'search'}><Search /></div>
      <div hidden={tab !== 'link'}><VideoLink /></div>
      <div hidden={tab !== 'ai'}><Draw active={tab === 'ai'} /></div>
    </Sided>
  )
}

function Files({ shown, setShown }: { shown: Shown; setShown: (shown: Shown) => void }) {
  const t = useTranslations('video')
  const { panel, library, media: actions } = useEditor()
  const { load } = library
  const open = panel === 'media'
  useEffect(() => { if (open) load() }, [open, load])
  const files = library.files && library.files.filter((file) => shown === 'all' || groupOf(file) === shown)
  const sending = library.sending.filter((one) => one.from === 'media')
  return (
    <div className="space-y-4">
      <LibraryChips value={shown} onChange={setShown} />
      {library.error && <p role="alert" className={ALERT}>{t(`errors.${library.error}`)}</p>}
      {files === null && !library.error && <p role="status" className="text-sm text-ink-muted">{t('editor.loading')}</p>}
      {files?.length === 0 && !sending.length && <p className="text-sm text-ink-muted">{t(shown === 'all' ? 'media.empty' : 'media.emptyGroup')}</p>}
      <ul className={GRID}>
        {sending.map((one) => <UploadTile key={one.key} one={one} dismiss={() => library.dismiss(one.key)} />)}
        {files?.map((file) => <FileTile key={file.id} file={file} remove={() => void library.remove([file])} />)}
        {shown === 'all' && files !== null && (
          <li>
            <button type="button" onClick={actions.addColor} className={cx('flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-300 p-2 text-center text-xs font-medium text-ink hover:bg-zinc-50', FOCUS)}>
              <Paintbrush size={20} aria-hidden="true" />{t('media.addColor')}
            </button>
          </li>
        )}
      </ul>
    </div>
  )
}

/** Across the whole panel: why a file failed takes more words than fit on a square. */
function FailedFile({ name, error, gone, label }: { name: string; error: VideoErrorCode; gone: (() => void) | null; label: string }) {
  const t = useTranslations('video.errors')
  return (
    <li className="col-span-full flex items-start gap-2 rounded-lg bg-red-50 py-2 pl-3 text-xs text-red-800">
      <Ban size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div role="alert" className="min-w-0 flex-1"><p className="truncate font-semibold">{name}</p><p className="mt-0.5 leading-relaxed break-words">{t(error)}</p></div>
      {gone && <IconButton icon={X} label={`${label}: ${name}`} onClick={gone} className="size-9 shrink-0 pointer-coarse:size-11" />}
    </li>
  )
}

function UploadTile({ one, dismiss }: { one: Sending; dismiss: () => void }) {
  const t = useTranslations('video')
  if (one.error) return <FailedFile name={one.name} error={one.error} gone={dismiss} label={t('media.dismiss')} />
  const done = Math.round(one.share * 100)
  return (
    <li>
      <div className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-zinc-100 text-ink-muted">
        {one.kind === 'audio' && <Music size={24} className="mb-6" aria-hidden="true" />}
        {one.kind && <UploadPreview file={one.file} kind={one.kind} />}
        <div className="absolute inset-x-1.5 bottom-1.5 rounded bg-zinc-950/75 px-1.5 py-1 text-white">
          <span className="block text-xs font-semibold tabular-nums">{done}%</span>
          <span role="progressbar" aria-label={one.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={done} className="mt-1 block h-1 overflow-hidden rounded-full bg-white/30"><span className="block h-full bg-white" style={{ width: `${done}%` }} /></span>
        </div>
      </div>
      <span className="mt-1 block truncate text-xs font-medium text-ink">{one.name}</span>
      <span className="block text-[11px] text-ink-muted">{t(one.share < 1 ? 'media.sending' : 'media.preparing')}</span>
    </li>
  )
}

/** The square of a file: its picture, its length, its name. `film` plays silently while the mouse or the keyboard is on it. */
function Tile({ picture, icon: Icon = ImageIcon, film, durationMs, name, label, cover, press, disabled, children, ...drag }: {
  picture: string | null; icon?: typeof ImageIcon; film?: string | null; durationMs: number; name?: string; label: string; cover?: ReactNode; press: () => void; disabled: boolean; children?: ReactNode; draggable?: boolean; onDragStart?: (event: React.DragEvent) => void
}) {
  const [near, setNear] = useState(false)
  return (
    <li className="group relative min-w-0">
      <button type="button" disabled={disabled} title={name} aria-label={label} onClick={press} onPointerEnter={() => setNear(true)} onPointerLeave={() => setNear(false)} onFocus={() => setNear(true)} onBlur={() => setNear(false)} className={cx('block w-full rounded-lg text-left', FOCUS)} {...drag}>
        <span className="relative flex aspect-square items-center justify-center overflow-hidden rounded-lg bg-zinc-100 text-ink-muted">
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed link of one hour or the provider's thumbnail, already small */}
          {picture ? <img src={picture} alt="" draggable={false} loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" /> : <Icon size={28} aria-hidden="true" />}
          {film && near && <video src={film} muted loop autoPlay playsInline aria-hidden="true" className="absolute inset-0 size-full object-cover motion-reduce:hidden" />}
          {durationMs > 0 && <span className="absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums"><Film size={11} aria-hidden="true" />{clock(durationMs)}</span>}
          {cover && <span role="status" className="absolute inset-0 flex items-center justify-center bg-white/85 p-2 text-center text-xs text-ink">{cover}</span>}
        </span>
        {name && <span className="mt-1 block truncate pr-7 text-xs font-medium text-ink">{name}</span>}
      </button>
      {children}
    </li>
  )
}

function StickButton({ name, press }: { name: string; press: () => void }) {
  const t = useTranslations('video.media')
  return (
    <button type="button" aria-label={`${t('stick')}: ${name}`} title={t('addOverlay')} onClick={press}
      className={cx('absolute top-1.5 right-1.5 h-7 rounded-md bg-white px-2 text-xs font-medium text-ink opacity-0 shadow group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100', FOCUS)}>{t('stick')}</button>
  )
}

function TileMenu({ name, entries }: { name: string; entries: MenuEntry[] }) {
  const t = useTranslations('video.media')
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  return (
    <>
      <button type="button" aria-haspopup="menu" aria-expanded={menu !== null} aria-label={t('more', { name })} title={t('more', { name })}
        onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); setMenu({ x: box.left, y: box.bottom + 4 }) }}
        className={cx('absolute right-0 bottom-0 flex size-6 items-center justify-center rounded text-ink-muted hover:bg-zinc-100 hover:text-ink', FOCUS)}><EllipsisVertical size={15} aria-hidden="true" /></button>
      {menu && <ContextMenu {...menu} label={name} entries={entries} close={() => setMenu(null)} />}
    </>
  )
}

/** Moving backgrounds of our own library: a click puts one in the video, words and pictures go over it. */
function Backgrounds() {
  const t = useTranslations('video')
  const { panel, media: actions } = useEditor()
  const { items, load, taking, take, error } = useStock()
  useEffect(() => { if (panel === 'media') load() }, [panel, load])
  return (
    <div className="space-y-3">
      <p className="text-xs text-ink-muted">{t('stock.backgroundsHint')}</p>
      {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      {items === null && !error && <p role="status" className="text-sm text-ink-muted">{t('editor.loading')}</p>}
      <ul className={GRID}>
        {items?.filter((item) => item.kind === 'video').map((item) => (
          <Tile key={item.id} picture={item.posterUrl} film={item.previewUrl} icon={Film} durationMs={item.durationMs} name={item.title} label={t('media.addClip', { name: item.title })}
            disabled={taking !== null} cover={taking === item.id && t('media.preparing')} press={() => void take(item, (file) => actions.addClip(file))}>
            {taking === null && <StickButton name={item.title} press={() => void take(item, (file) => actions.addOverlay(file))} />}
            {taking === null && <TileMenu name={item.title} entries={[
              { label: t('media.replace'), keys: '', run: () => void take(item, (file) => actions.replace?.(file)), disabled: !actions.replace },
              { label: t('media.addOverlay'), keys: '', run: () => void take(item, (file) => actions.addOverlay(file)) },
            ]} />}
          </Tile>
        ))}
      </ul>
    </div>
  )
}

function FileTile({ file, remove }: { file: VideoMedia; remove: () => void }) {
  const t = useTranslations('video.media')
  const { media: actions } = useEditor()
  // Photos of the Aset page have no name of their own.
  const name = file.title || t(file.kind === 'image' ? `groups.${groupOf(file)}` : 'unnamed')
  if (file.status === 'failed') return <FailedFile name={name} error={file.error ?? 'server'} gone={remove} label={t('remove')} />
  const ready = file.status === 'ready'
  const sound = file.kind === 'audio'
  const picture = file.posterUrl ?? (file.kind === 'image' ? file.url : null)
  const entries: MenuEntry[] = [
    ...(ready && !sound ? [{ label: t('replace'), keys: '', run: () => actions.replace?.(file), disabled: !actions.replace }, { label: t('addOverlay'), keys: '', run: () => actions.addOverlay(file) }] : []),
    ...(ready && sound ? [{ label: t('addMusic'), keys: '', run: () => actions.addAudio(file, 'music') }, { label: t('addSfx'), keys: '', run: () => actions.addAudio(file, 'sfx') }] : []),
    { label: t('remove'), keys: '', run: remove },
  ]
  return (
    <Tile picture={picture && plainUrl(picture)} icon={sound ? Music : file.kind === 'video' ? Film : ImageIcon} durationMs={file.durationMs} name={name}
      label={sound ? `${t('addMusic')}: ${name}` : t('addClip', { name })} disabled={!ready} cover={!ready && t('preparing')}
      press={() => sound ? actions.addAudio(file, 'music') : actions.addClip(file)}
      draggable={ready} onDragStart={(event) => { event.dataTransfer.setData(DRAGGED_FILE, file.id); event.dataTransfer.effectAllowed = 'copy' }}>
      {ready && !sound && <StickButton name={name} press={() => actions.addOverlay(file)} />}
      <TileMenu name={name} entries={entries} />
    </Tile>
  )
}

/** Starts an import and follows it until its file is ready. */
async function fetchFile(body: unknown, onProgress: (job: VideoJob) => void): Promise<VideoMedia> {
  const { id, jobId } = await videoApi<{ id: string; jobId: string }>('import', { method: 'POST', body })
  await followJob(jobId, onProgress)
  return followMedia(id)
}

function Search() {
  const t = useTranslations('video')
  const id = useId()
  const { library, media: actions } = useEditor()
  const [kind, setKind] = useState<'video' | 'image'>('image')
  const [byLink, setByLink] = useState(false)
  const [link, setLink] = useState('')
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<MediaHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [fetching, setFetching] = useState<Record<string, VideoJob | null>>({})
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const find = async (jenis: 'video' | 'image') => {
    if (!query.trim()) return
    setSearching(true)
    setError(null)
    try {
      setHits((await videoApi<{ hits: MediaHit[] }>(`search?${new URLSearchParams({ q: query.trim(), jenis })}`)).hits)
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
      library.arrived(file)
      actions.addClip(file)
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setFetching((before) => Object.fromEntries(Object.entries(before).filter(([key]) => key !== hit.key)))
    }
  }
  const choose = (next: 'video' | 'image' | 'link') => {
    setByLink(next === 'link')
    if (next === 'link' || next === kind) return
    setKind(next)
    setHits(null)
    // Another kind searches again at once; the first search waits for Enter.
    if (hits) void find(next)
  }
  /** An address pasted among the search words is a picture link. */
  const write = (text: string) => {
    if (!/^\s*https?:\/\//i.test(text)) return setQuery(text.slice(0, 100))
    setLink(text.trim())
    setQuery('')
    setByLink(true)
  }
  return (
    <div className="space-y-3">
      <Chips label={t('media.kind')} value={byLink ? 'link' : kind} options={[['image', t('media.photos')], ['video', t('media.videos')], ['link', t('media.pictureLink')]]} onChange={choose} />
      <div hidden={!byLink}><LinkForm picture url={link} setUrl={setLink} /></div>
      <div hidden={byLink} className="space-y-3">
        <form role="search" onSubmit={(event) => { event.preventDefault(); void find(kind) }}>
          <label htmlFor={id} className="sr-only">{t('media.searchLabel')}</label>
          <div className="relative">
            <SearchIcon size={16} aria-hidden="true" className="absolute top-3 left-3 text-ink-muted" />
            <input id={id} type="search" enterKeyHint="search" maxLength={2000} placeholder={t('media.searchLabel')} value={query} onChange={(event) => write(event.target.value)} className={cx(FIELD, 'h-10 pl-9')} />
          </div>
        </form>
        <p className="text-xs text-ink-muted">{t('media.searchHint')}</p>
        {error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
        {searching && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('media.searching')}</p>}
        {!searching && hits?.length === 0 && <p role="status" className="text-sm text-ink-muted">{t('media.none')}</p>}
        {!searching && (
          <ul className={GRID}>
            {hits?.map((hit) => {
              const job = fetching[hit.key]
              const busy = hit.key in fetching
              return (
                <Tile key={hit.key} picture={hit.thumbUrl} durationMs={hit.durationMs} label={t('media.addClip', { name: hit.title })} disabled={busy} press={() => void take(hit)}
                  cover={busy && t('media.fetching', { step: t(`steps.${job?.step || 'waiting'}`), percent: job?.progress ?? 0 })}>
                  <a href={hit.pageUrl} target="_blank" rel="noreferrer" title={hit.title} className={cx('mt-1 block rounded text-[11px] text-ink-muted hover:text-ink hover:underline', FOCUS)}>
                    <span className="block truncate">{hit.author || t('media.noAuthor')}</span><span className="block truncate">{hit.license}</span>
                  </a>
                </Tile>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}

/** The editor as it is when something slow is done, so its file goes where the playhead is by then. Null once the editor was left. */
function useEditorNow() {
  const editor = useEditor()
  const now = useRef<typeof editor | null>(null)
  useEffect(() => {
    now.current = editor
    return () => { now.current = null }
  }, [editor])
  return now
}

/** Tried from our own servers without an account (31 Dec 2026): YouTube and Vimeo turn every request down, so the text under the row sends those to Unggah. */
const LINK_SITES = [['Instagram', InstagramIcon], ['TikTok', TikTokIcon], ['Facebook', FacebookIcon], ['X', XIcon], ['Pinterest', PinterestIcon], ['YouTube', YouTubeIcon], ['Vimeo', VimeoIcon]] as const

function VideoLink() {
  const t = useTranslations('video.media')
  const [url, setUrl] = useState('')
  return (
    <div className="space-y-3">
      <div className="space-y-2">
        <p className="text-[13px] font-medium text-ink">{t('linkSites')}</p>
        <ul className="flex flex-wrap gap-1.5">
          {LINK_SITES.map(([name, Icon]) => (
            <li key={name} className="flex items-center gap-1.5 rounded-lg border border-hairline px-2 py-1.5 text-xs text-ink"><Icon size={14} className="shrink-0" />{name}</li>
          ))}
        </ul>
        <p className="text-xs text-ink-muted">{t('linkSitesHint')}</p>
      </div>
      <LinkForm url={url} setUrl={setUrl} />
    </div>
  )
}

/** A pasted link, to a video (Tautan) or to a picture (Cari); what it brings goes into the video by itself, as a drawn picture does. */
function LinkForm({ picture, url, setUrl }: { picture?: boolean; url: string; setUrl: (url: string) => void }) {
  const t = useTranslations('video')
  const id = useId()
  const { library, say } = useEditor()
  const now = useEditorNow()
  const [rights, setRights] = useState(false)
  const [busy, setBusy] = useState(false)
  const [job, setJob] = useState<VideoJob | null>(null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const fetchLink = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setJob(null)
    setBusy(true)
    try {
      const file = await fetchFile({ url: url.trim(), rights: true }, setJob)
      library.arrived(file)
      setUrl('')
      setRights(false)
      if (now.current && !now.current.locked) now.current.media.addClip(file)
      else say(t('media.done'))
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={fetchLink} className="space-y-3">
      <div>
        <label htmlFor={id} className="mb-1 block text-xs text-ink-muted">{t(picture ? 'media.pictureLabel' : 'media.linkLabel')}</label>
        <input id={id} type="url" required aria-describedby={`${id}-hint`} disabled={busy} value={url} placeholder={t(picture ? 'media.picturePlaceholder' : 'media.linkPlaceholder')} onChange={(event) => { setUrl(event.target.value); setRights(false) }} className={cx(FIELD, 'h-10')} />
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-ink-muted">{t(picture ? 'media.pictureHint' : 'media.linkHint')}</p>
      </div>
      <label className="flex min-h-10 items-center gap-2 text-sm text-ink"><input type="checkbox" disabled={busy} checked={rights} onChange={(event) => setRights(event.target.checked)} className="size-4 shrink-0 accent-accent" />{t(picture ? 'media.pictureRights' : 'media.rights')}</label>
      <button type="submit" disabled={busy || !rights || !url.trim()} className={cx(PRIMARY, 'w-full')}>
        {busy ? <><LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('media.linkBusy')}</> : <><Link2 size={16} aria-hidden="true" />{t(picture ? 'media.pictureFetch' : 'media.fetch')}</>}
      </button>
      {busy && <p role="status" className="text-xs text-ink-muted">{t('media.fetching', { step: t(`steps.${job?.step || 'waiting'}`), percent: job?.progress ?? 0 })}</p>}
      {error === 'source_blocked' ? <Note tone="bad" icon={Ban} title={t(picture ? 'media.pictureRefused' : 'media.refused')} text={t(picture ? 'media.pictureRefusedHint' : 'media.refusedHint')} /> : error && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
    </form>
  )
}

/** A picture the image model draws, for the credits of one picture; it goes into the video by itself. The price is read whenever its tab opens, so a short balance shows before the click. */
function Draw({ active }: { active: boolean }) {
  const t = useTranslations('video')
  const id = useId()
  const router = useRouter()
  const { doc, library, say } = useEditor()
  const now = useEditorNow()
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [price, setPrice] = useState<ImagePrice | null>(null)
  useEffect(() => {
    if (!active || busy) return
    let current = true
    // Without an answer the button stays on; the server checks the balance anyway.
    videoApi<ImagePrice>('image').then((terms) => { if (current) setPrice(terms) }, () => {})
    return () => { current = false }
  }, [active, busy])
  const short = price ? price.cost - price.left : 0
  const draw = async () => {
    setError(null)
    setBusy(true)
    try {
      const terms = await videoApi<ImagePrice>('image')
      setPrice(terms)
      if (terms.left < terms.cost) return
      if (!await confirmDialog({ title: t('media.drawAsk'), description: terms.trial ? t('media.drawTrial', { left: terms.left }) : t('media.drawCost', { cost: terms.cost, left: terms.left }), confirmLabel: t('media.draw'), icon: Sparkles })) return
      const made = await videoApi<{ id: string; jobId: string }>('image', { method: 'POST', body: { prompt: prompt.trim(), ratio: doc.ratio } })
      await followJob(made.jobId)
      const picture = await followMedia(made.id)
      library.arrived(picture)
      setPrompt('')
      if (now.current && !now.current.locked) now.current.media.addClip(picture)
      else say(t('media.drawn'))
    } catch (cause) {
      const code = errorCode(cause)
      setError(code)
      if (code === 'trial') void showUpgradeDialog(router.push)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-3">
      <div>
        <label htmlFor={id} className="mb-1 block text-xs text-ink-muted">{t('media.drawLabel')}</label>
        <textarea id={id} rows={4} maxLength={IMAGE_PROMPT_MAX} disabled={busy} value={prompt} placeholder={t('media.drawPlaceholder')} onChange={(event) => setPrompt(event.target.value)} className={cx(FIELD, 'py-2')} />
      </div>
      <button type="button" disabled={busy || short > 0 || prompt.trim().length < 3} onClick={() => void draw()} className={cx(PRIMARY, 'w-full')}>
        {busy ? <><LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('media.drawing')}</> : <><Sparkles size={16} aria-hidden="true" />{t('media.draw')}</>}
      </button>
      {short > 0 && price && (
        <Note tone="warn" icon={Coins} title={price.trial ? t('media.trialUsed') : t('media.short', { short })} text={price.trial ? t('media.trialUsedHint') : t('media.shortHint', { cost: price.cost, left: price.left })}>
          {price.trial
            ? <button type="button" className={cx(SECONDARY, 'h-9')} onClick={() => void showUpgradeDialog(router.push)}>{t('media.seePlans')}</button>
            : <Link href={UPGRADE_HREF} className={cx(SECONDARY, 'h-9')}>{t('media.addCredits')}</Link>}
        </Note>
      )}
      {error && short <= 0 && <p role="alert" className={ALERT}>{t(`errors.${error}`)}</p>}
      <p className="text-xs text-ink-muted">{t('media.drawHint')}</p>
    </div>
  )
}
