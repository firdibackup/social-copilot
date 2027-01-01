'use client'

import { useTranslations } from 'next-intl'

import { Check, Film, Image as ImageIcon, Music, Pause, Play, Sparkles, Tag, Trash2, X } from 'lucide-react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { MediaImage } from '@/components/media-image'
import { Notice } from '@/components/notice'
import { useVideoLibrary } from '@/components/use-video-library'
import type { Asset, AssetGroup, AssetLibrary } from '@/lib/assets'
import { tagCost } from '@/lib/billing-options'
import type { StorageOverview } from '@/lib/storage-quota-options'
import { groupOf, type LibraryGroup } from '@/lib/video/library'
import { uploadKind, type AssetKind, type VideoMedia } from '@/lib/video/options'
import { deleteAssetsAction, moveAssetsAction, setAssetActiveAction, tagAssetsAction } from './actions'
import { AssetPanel } from './asset-panel'
import { CleanupPanel } from './cleanup-panel'
import { MediaLibrary } from './media-library'
import { usePhotoQueue, type PhotoChoice, type PhotoQueue } from './photo-queue'
import { ProductCard } from './product-card'
import { StorageCard } from './storage-card'
import { confirmDelete, DANGER_BUTTON, Feedback, FIELD, SECONDARY_BUTTON, useAssetAction } from './ui'
import { UploadZone } from './upload-zone'
import { UploadingTile } from './uploading-tile'
import { WebsiteCard } from './website-card'

type Tab = 'mine' | 'video' | 'audio' | 'ai'
/** The tab in the address, so a link can open it and a reload keeps it. */
const TAB_NAMES = { mine: 'foto', video: 'video', audio: 'audio', ai: 'ai' } as const satisfies Record<Tab, string>
const TAB_ICONS = { mine: ImageIcon, video: Film, audio: Music, ai: Sparkles }
const isTab = (value: string): value is Tab => Object.hasOwn(TAB_NAMES, value)
const tabNamed = (name: string | null): Tab => Object.keys(TAB_NAMES).filter(isTab).find((tab) => TAB_NAMES[tab] === name) ?? 'mine'
const groupFor = (tab: Tab): LibraryGroup => tab === 'mine' ? 'image' : tab

/** Photos take every format this browser can open, not only what the video editor reads. */
const kindOf = (file: File) => uploadKind(file.name, file.type) ?? (file.type.startsWith('image/') ? 'image' : null)
const TAB_OF = { image: 'mine', video: 'video', audio: 'audio' } as const satisfies Record<AssetKind, Tab>

const MAX_VISIBLE_TAGS = 3

/** Photos of one product in their product order, so "Image N" matches what AI is sent. */
const byPosition = (left: Asset, right: Asset) =>
  (left.groupPosition ?? Number.MAX_SAFE_INTEGER) - (right.groupPosition ?? Number.MAX_SAFE_INTEGER)

interface AssetLibraryViewProps {
  rates: { asset_tags: number; website_catalog: number }
  library: AssetLibrary
  /** The files of the video editor; null without access to it. */
  media: VideoMedia[] | 'failed' | null
  /** Null when it couldn't be read. */
  storage: StorageOverview | null
  /** The website saved in Brand, or ''. */
  websiteUrl: string
}

export function AssetLibraryView({ library, media, storage, websiteUrl, rates }: AssetLibraryViewProps) {
  const t = useTranslations('assets')
  const query = useSearchParams()
  const files = useVideoLibrary(Array.isArray(media) ? media : [])
  const router = useRouter()
  // Video files come and go through their own API, so the page doesn't know that the room left has changed.
  const stored = files.files?.map((file) => file.id).join() ?? ''
  const measured = useRef(stored)
  useEffect(() => {
    if (measured.current === stored) return
    measured.current = stored
    router.refresh()
  }, [stored, router])
  const countOf = (of: Tab) => files.files?.filter((file) => groupOf(file) === groupFor(of)).length ?? 0
  const [chosen, setTab] = useState<Tab>(() => tabNamed(query.get('tab')))
  // Without the video editor there are photos only.
  const tab = media === null && (chosen === 'video' || chosen === 'audio') ? 'mine' : chosen
  // Pictures made for or uploaded in the video editor, beside those for posts.
  const [source, setSource] = useState<'posts' | 'editor' | null>(null)
  const editorPictures = (tab === 'mine' || tab === 'ai') && countOf(tab) > 0
  // Without a choice an empty list of AI pictures gives way; an empty one of photos is where they are uploaded.
  const fromEditor = source ? source === 'editor' : tab === 'ai' && library.ai.length === 0
  const [filter, setFilter] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [editingId, setEditingId] = useState<string | null>(null)
  const panelRef = useRef<HTMLDialogElement>(null)
  const photos = usePhotoQueue(library.mine)
  /** Some of the files last offered were not taken. */
  const [strange, setStrange] = useState(false)
  // The address follows the tab once nothing is on its way: Next loads the whole page again when the address changes
  // under a running server action, and that would break off an upload.
  const underWay = photos.busy || files.sending.some((row) => !row.error)
  useEffect(() => {
    const url = new URL(window.location.href)
    if (underWay || tabNamed(url.searchParams.get('tab')) === tab) return
    url.searchParams.set('tab', TAB_NAMES[tab])
    window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
  }, [tab, underWay])
  const uploading = photos.rows.some((row) => !row.error && row.state !== 'done') || files.sending.some((row) => !row.error && row.share < 1)
  useEffect(() => {
    if (!uploading) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [uploading])
  // `?bersihkan=1` comes from the storage-full dialog; the button by the tabs opens the same panel.
  const askedToClean = query.get('bersihkan') === '1'
  const [cleaning, setCleaning] = useState(askedToClean)
  // Already on Aset when the dialog sends the owner here: the page stays mounted, so open it on the change.
  const [lastAsked, setLastAsked] = useState(askedToClean)
  if (lastAsked !== askedToClean) {
    setLastAsked(askedToClean)
    if (askedToClean) setCleaning(true)
  }

  function closeCleanup() {
    setCleaning(false)
    const url = new URL(window.location.href)
    if (url.searchParams.has('bersihkan')) {
      url.searchParams.delete('bersihkan')
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
    }
  }

  const groupById = new Map(library.groups.map((group) => [group.id, group]))
  const activeFilter = filter && groupById.has(filter) ? filter : null
  const filterGroup = activeFilter ? groupById.get(activeFilter) : undefined
  const assets =
    tab === 'ai'
      ? library.ai
      : activeFilter
        ? library.mine.filter((asset) => asset.groupId === activeFilter).sort(byPosition)
        : library.mine
  // Photos that left the view (deleted, moved out of the filtered product) drop out of the selection.
  const selected = assets.filter((asset) => picked.has(asset.id)).map((asset) => asset.id)
  const covers = new Map<string, string>()
  for (const asset of [...library.mine].sort(byPosition)) {
    if (asset.groupId && !covers.has(asset.groupId)) covers.set(asset.groupId, asset.url)
  }
  const editing = [...library.mine, ...library.ai].find((asset) => asset.id === editingId) ?? null

  function toggle(id: string) {
    setPicked((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function switchTab(next: Tab) {
    setTab(next)
    setSource(null)
    setPicked(new Set())
    setStrange(false)
  }

  /** Every file goes to its own tab, and the page shows that tab, so nobody has to look for what was just uploaded. Photos from another tab get no AI tags: those cost credits. */
  function take(chosenFiles: readonly File[], photo: PhotoChoice = { groupId: '', autoTag: false }) {
    const fit: Record<AssetKind, File[]> = { image: [], video: [], audio: [] }
    const order: AssetKind[] = []
    for (const file of chosenFiles) {
      const kind = kindOf(file)
      if (!kind || (kind !== 'image' && !Array.isArray(media))) continue
      fit[kind].push(file)
      if (!order.includes(kind)) order.push(kind)
    }
    const target = order.map((kind) => TAB_OF[kind])
    if (target.length && !target.some((one) => one === tab)) switchTab(target[0])
    setStrange(fit.image.length + fit.video.length + fit.audio.length < chosenFiles.length)
    if (fit.image.length) {
      setSource((before) => before === 'editor' ? 'posts' : before)
      if (activeFilter && activeFilter !== photo.groupId) setFilter(photo.groupId || null)
      photos.send(fit.image, photo)
    }
    for (const kind of ['video', 'audio'] as const) if (fit[kind].length) files.send(fit[kind], { from: kind })
  }

  function openPanel(id: string) {
    setEditingId(id)
    panelRef.current?.showModal()
  }

  return (
    <div className="space-y-5">
      {cleaning && (
        <CleanupPanel
          onClose={closeCleanup}
          onShowMine={() => {
            closeCleanup()
            switchTab('mine')
          }}
        />
      )}

      <StorageCard storage={storage} video={media !== null} onClean={cleaning ? null : () => setCleaning(true)} />

      <div className="border-b border-hairline">
        <div data-tour="aset-jenis" role="tablist" aria-label={t('assetLibrary.text1')} className="flex min-w-0 overflow-x-auto overflow-y-hidden [scrollbar-width:none] sm:gap-1">
          {(
            [
              ['mine', t('assetLibrary.text2'), library.mine.length + countOf('mine')],
              ...(media === null ? [] : [['video', t('media.tabs.video'), countOf('video')], ['audio', t('media.tabs.audio'), countOf('audio')]] as const),
              ['ai', t('assetLibrary.text3'), library.ai.length + countOf('ai')],
            ] as const
          ).map(([value, label, count]) => {
            const Icon = TAB_ICONS[value]
            return (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => switchTab(value)}
              className={`inline-flex shrink-0 items-center gap-1 border-b-2 px-2 py-2.5 sm:gap-1.5 sm:px-3 text-sm font-medium transition-colors ${
                tab === value ? 'border-accent text-accent-deep' : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              <Icon size={14} aria-hidden="true" className="max-sm:hidden" />
              {label}
              <span className="text-xs text-ink-soft">{count}</span>
            </button>
            )
          })}
        </div>
      </div>

      {strange && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">{t(Array.isArray(media) ? 'media.strange' : 'media.photosOnly')}</p>}

      {editorPictures && (
        <div role="group" aria-label={t('media.origin')} className="flex flex-wrap gap-1.5">
          {([false, true] as const).map((editor) => (
            <button key={String(editor)} type="button" aria-pressed={fromEditor === editor} onClick={() => { setSource(editor ? 'editor' : 'posts'); setPicked(new Set()) }}
              className={`min-h-9 rounded-full border px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent ${fromEditor === editor ? 'border-accent bg-accent-soft text-accent-deep' : 'border-hairline text-ink-muted hover:text-ink'}`}>
              {t(editor ? 'media.fromEditor' : 'media.forPosts')} <span className="tabular-nums">{editor ? countOf(tab) : library[tab].length}</span>
            </button>
          ))}
        </div>
      )}

      {tab === 'video' || tab === 'audio' || (editorPictures && fromEditor) ? (
        media === 'failed' ? <Notice tone="warning">{t('media.failed')}</Notice> : <MediaLibrary key={tab} library={files} group={groupFor(tab)} take={take} />
      ) : tab === 'mine' ? (
        <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="space-y-4">
            <ProductCard
              groups={library.groups}
              covers={covers}
              filter={activeFilter}
              onFilter={(groupId) => {
                setFilter(groupId)
                setPicked(new Set())
              }}
            />
            <WebsiteCard websiteUrl={websiteUrl} creditCost={rates.website_catalog} />
          </aside>
          <div className="min-w-0 space-y-4">
            <UploadZone groups={library.groups} defaultGroupId={activeFilter} creditCost={rates.asset_tags} photos={photos} take={take} />
            {filterGroup && (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-ink-muted">{t('assetLibrary.text6')}</span>
                <span className="font-medium text-ink">{filterGroup.title}</span>
                <button
                  type="button"
                  onClick={() => setFilter(null)}
                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-accent hover:bg-accent-soft"
                >
                  <X size={12} aria-hidden="true" />
                  {t('assetLibrary.text7')}</button>
              </div>
            )}
            <PhotoGrid
              photos={photos}
              tab={tab}
              assets={assets}
              groups={library.groups}
              groupById={groupById}
              numbered={activeFilter !== null}
              selected={selected}
              onToggle={toggle}
              onSelectAll={(all) => setPicked(new Set(all ? assets.map((asset) => asset.id) : []))}
              onOpen={openPanel}
              emptyText={
                filterGroup
                  ? t('assetLibrary.text8')
                  : t('assetLibrary.text9')
              }
            />
          </div>
        </div>
      ) : (
        <PhotoGrid
          tab={tab}
          assets={assets}
          groups={library.groups}
          groupById={groupById}
          numbered={false}
          selected={selected}
          onToggle={toggle}
          onSelectAll={(all) => setPicked(new Set(all ? assets.map((asset) => asset.id) : []))}
          onOpen={openPanel}
          emptyText={t('assetLibrary.text10')}
        />
      )}

      <dialog
        ref={panelRef}
        aria-labelledby="panel-judul"
        onClose={() => setEditingId(null)}
        className="m-auto w-[min(44rem,calc(100%-2rem))] rounded-2xl p-0 backdrop:bg-[rgba(20,21,31,0.3)] backdrop:backdrop-blur-[2px]"
      >
        {editing && (
          <AssetPanel
            key={editing.id}
            asset={editing}
            groups={library.groups}
            onClose={() => panelRef.current?.close()}
          />
        )}
      </dialog>
    </div>
  )
}

interface PhotoGridProps {
  /** Where photos can be uploaded: those on their way stand in front. */
  photos?: PhotoQueue
  tab: 'mine' | 'ai'
  assets: Asset[]
  groups: AssetGroup[]
  groupById: Map<string, AssetGroup>
  /** Label photos "Image N", as inside one product. */
  numbered: boolean
  selected: string[]
  onToggle: (id: string) => void
  onSelectAll: (all: boolean) => void
  onOpen: (id: string) => void
  emptyText: string
}

function PhotoGrid(props: PhotoGridProps) {
  const t = useTranslations('assets')
  const { photos, tab, assets, groups, groupById, numbered, selected, onToggle, onSelectAll, onOpen, emptyText } = props
  const coming = photos?.rows ?? []
  const action = useAssetAction()
  if (assets.length === 0 && coming.length === 0) {
    return <p className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-ink-muted">{emptyText}</p>
  }
  const allSelected = selected.length === assets.length
  return (
    <section data-tour="aset-foto" aria-label={t('assetLibrary.text11')} className="space-y-3">
      {assets.length > 0 && <div className="flex min-h-9 items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-muted">
          <input
            type="checkbox"
            checked={allSelected}
            ref={(input) => {
              if (input) input.indeterminate = selected.length > 0 && !allSelected
            }}
            onChange={(event) => onSelectAll(event.target.checked)}
            className="size-4 accent-teal-700"
          />
          {t('assetLibrary.selectAll', { count: assets.length })}
        </label>
        {tab === 'mine' && <p className="hidden text-xs text-ink-soft sm:block">{t('assetLibrary.text13')}</p>}
      </div>}
      {selected.length > 0 && <BulkBar tab={tab} ids={selected} groups={groups} action={action} onClear={() => onSelectAll(false)} />}
      {selected.length === 0 && <Feedback state={action.state} />}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {coming.map((row, index) => (
          <UploadingTile key={row.key} file={row.file} kind="image" first={index === 0} done={row.state === 'done'} error={row.error} dismiss={() => photos?.dismiss(row.key)}
            label={t(`media.photo.${row.state}`)} />
        ))}
        {assets.map((asset, index) => (
          <AssetTile
            key={asset.id}
            asset={asset}
            label={numbered ? t('assetLibrary.text14', { v0: index + 1 }) : null}
            product={tab === 'mine' && !numbered && asset.groupId ? (groupById.get(asset.groupId)?.title ?? null) : null}
            checked={selected.includes(asset.id)}
            onToggle={() => onToggle(asset.id)}
            onOpen={() => onOpen(asset.id)}
          />
        ))}
      </ul>
    </section>
  )
}

interface AssetTileProps {
  asset: Asset
  label: string | null
  product: string | null
  checked: boolean
  onToggle: () => void
  onOpen: () => void
}

function AssetTile({ asset, label, product, checked, onToggle, onOpen }: AssetTileProps) {
  const t = useTranslations('assets')
  const own = asset.origin !== 'ai'
  const paused = own && !asset.isActive
  const extraTags = asset.tags.length - MAX_VISIBLE_TAGS
  return (
    <li className="min-w-0">
      <div
        className={`group/tile relative overflow-hidden rounded-lg bg-zinc-100 ring-2 transition-shadow ${
          checked ? 'ring-accent' : 'ring-transparent'
        }`}
      >
        <button type="button" onClick={onOpen} className="block w-full focus-visible:outline-2 focus-visible:outline-accent">
          <MediaImage src={asset.url} className={`aspect-square w-full object-cover ${paused ? 'opacity-50' : ''}`} />
          <span className="sr-only">{t('assetLibrary.text15')}{label ? ` ${label}` : ''}</span>
        </button>
        <label
          className={`absolute top-2 left-2 flex size-7 cursor-pointer items-center justify-center rounded-md border transition-colors ${
            checked
              ? 'border-accent bg-accent text-white'
              : 'border-white/80 bg-zinc-950/30 text-transparent opacity-100 sm:opacity-0 sm:group-hover/tile:opacity-100 has-focus-visible:opacity-100'
          }`}
        >
          <input type="checkbox" checked={checked} onChange={onToggle} className="sr-only" />
          <Check size={16} aria-hidden="true" />
          <span className="sr-only">{t('assetLibrary.text16')}</span>
        </label>
        <div className="pointer-events-none absolute right-2 bottom-2 left-2 flex flex-wrap items-end justify-between gap-1">
          {label && <span className="rounded bg-zinc-950/75 px-1.5 py-0.5 text-xs font-medium text-white">{label}</span>}
          {paused && (
            <span className="ml-auto inline-flex items-center gap-1 rounded bg-zinc-950/75 px-1.5 py-0.5 text-xs font-medium text-white">
              <Pause size={12} aria-hidden="true" />
              {t('assetLibrary.text17')}</span>
          )}
        </div>
      </div>
      {(product || asset.tags.length > 0) && (
        <div className="mt-1.5 space-y-1">
          {product && <p className="truncate text-xs font-medium text-ink">{product}</p>}
          {asset.tags.length > 0 && (
            <ul className="flex flex-wrap gap-1" aria-label={t('assetLibrary.text18')}>
              {asset.tags.slice(0, MAX_VISIBLE_TAGS).map((tag) => (
                <li key={tag} className="max-w-full truncate rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-ink-muted">
                  {tag}
                </li>
              ))}
              {extraTags > 0 && <li className="px-1 py-0.5 text-xs text-ink-soft">+{extraTags}</li>}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

interface BulkBarProps {
  tab: 'mine' | 'ai'
  ids: string[]
  groups: AssetGroup[]
  /** Owned by the grid, so the result stays in view after the selection clears. */
  action: ReturnType<typeof useAssetAction>
  onClear: () => void
}

/** What the selected photos can do at once. AI results can only be deleted: AI never uses them as product photos. */
function BulkBar({ tab, ids, groups, action, onClear }: BulkBarProps) {
  const t = useTranslations('assets')
  const [target, setTarget] = useState('')
  const clearOnSuccess = (result: { error: string | null }) => {
    if (!result.error) onClear()
  }

  return (
    <div className="sticky top-0 z-10 space-y-1 rounded-xl border border-hairline bg-paper/95 p-2 shadow-sm backdrop-blur">
      <div className="flex flex-wrap items-center gap-2">
        <span className="px-2 text-sm font-semibold text-ink">{t('assetLibrary.selected', { count: ids.length })}</span>
        {tab === 'mine' && (
          <>
            <div className="flex items-center gap-1">
              <label className="sr-only" htmlFor="bulk-produk">
                {t('assetLibrary.text20')}</label>
              <select
                id="bulk-produk"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
                className={`${FIELD} max-w-44 min-h-9`}
              >
                <option value="">{t('assetLibrary.text21')}</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={action.pending}
                onClick={() => action.run(moveAssetsAction, { id: ids, groupId: target }, clearOnSuccess)}
                className={`${SECONDARY_BUTTON} min-h-9`}
              >
                {target ? t('assetLibrary.text22') : t('assetLibrary.text23')}
              </button>
            </div>
            <button
              type="button"
              disabled={action.pending}
              onClick={() => action.run(setAssetActiveAction, { id: ids, active: 'true' })}
              className={`${SECONDARY_BUTTON} min-h-9`}
            >
              <Play size={14} aria-hidden="true" />
              {t('assetLibrary.text24')}</button>
            <button
              type="button"
              disabled={action.pending}
              onClick={() => action.run(setAssetActiveAction, { id: ids, active: 'false' })}
              className={`${SECONDARY_BUTTON} min-h-9`}
            >
              <Pause size={14} aria-hidden="true" />
              {t('assetLibrary.text25')}</button>
            <button
              type="button"
              disabled={action.pending}
              onClick={() => action.run(tagAssetsAction, { id: ids })}
              className={`${SECONDARY_BUTTON} min-h-9`}
            >
              <Tag size={14} aria-hidden="true" />
              {t('assetLibrary.text26')}<span className="text-xs text-ink-muted">{t('shared.credits', { count: tagCost(ids.length) })}</span>
            </button>
          </>
        )}
        <button
          type="button"
          disabled={action.pending}
          onClick={async () => {
            if (await confirmDelete(ids.length, t)) action.run(deleteAssetsAction, { id: ids }, clearOnSuccess)
          }}
          className={`${DANGER_BUTTON} min-h-9`}
        >
          <Trash2 size={14} aria-hidden="true" />
          {t('assetLibrary.text27')}</button>
        <button
          type="button"
          onClick={onClear}
          className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm text-ink-muted hover:bg-zinc-100 hover:text-ink"
        >
          <X size={14} aria-hidden="true" />
          {t('assetLibrary.text28')}</button>
      </div>
      <div aria-live="polite" className="px-2">
        {action.pending ? <p className="text-xs text-ink-muted">{t('assetLibrary.text29')}</p> : <Feedback state={action.state} />}
      </div>
    </div>
  )
}
