'use client'

import { useTranslations, useLocale } from 'next-intl'
import { intlLocale } from '@/i18n/locale-config'

import { Check, ChevronLeft, ChevronRight, ExternalLink, Grid2x2, ImagePlus, Sparkles, Trash2, UserSearch } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { GridSplitter, type GridSelection, type GridTile } from '@/components/grid-splitter'
import { LoadingState } from '@/components/loading-state'
import { ExternalImage, MediaImage } from '@/components/media-image'
import { Notice } from '@/components/notice'
import { useStorageFull } from '@/components/storage-full'
import {
  arrangeGroup,
  DESCRIPTION_MAX_LENGTH,
  MAX_GROUP_IMAGES,
  MAX_REFERENCES,
  NOTE_MAX_LENGTH,
  REFERENCE_LABELS,
  type BrandReference,
  type ReferenceLabel,
  type ReferenceSource,
} from '@/lib/brand-options'
import { toReferenceJpeg } from '@/lib/image'
import type { InstagramPost } from '@/lib/instagram'
import { paletteFromBlob } from '@/lib/palette'
import {
  appendReferenceImageAction,
  classifyGridTilesAction,
  deleteReferenceAction,
  importReferencesAction,
  listOwnPostsAction,
  listProfilePostsAction,
  setReferenceLabelAction,
  startReferenceGroupAction,
  updateReferenceAction,
  uploadReferenceAction,
  type PostsResult,
} from './actions'
import { BUTTON, CARD, FIELD, LABEL, PRIMARY_BUTTON } from './form-style'

/** importReferencesAction takes at most this many at once. */
const MAX_IMPORT = 12

const SOURCE_LABELS: Record<ReferenceSource, string> = {
  upload: 'Unggahan',
  website: 'Website',
  instagram: 'Akun sendiri',
  discovery: 'Akun lain',
}

interface ReferencesPanelProps {
  references: BrandReference[]
  instagramUsername: string | null
  /** Credits one AI batch of grid tiles costs (catalog rate reference_labels). */
  labelCredits: number
}

export function ReferencesPanel({ references, instagramUsername, labelCredits }: ReferencesPanelProps) {
  const t = useTranslations('brand')
  useMissingPalettes(references)

  const room = MAX_REFERENCES - references.length
  const permalinks = new Set(references.map((reference) => reference.permalink).filter(Boolean))

  return (
    <section data-tour="referensi" aria-labelledby="referensi-desain" className="space-y-4">
      <div className="space-y-1">
        <h2 id="referensi-desain" className="text-lg font-semibold tracking-tight text-zinc-900">
          {t('referencesPanel.text1')}{' '}
          <span className="text-sm font-normal text-zinc-500">
            ({references.length}/{MAX_REFERENCES})
          </span>
        </h2>
        {/* Why references matter is the Brand tab's intro (ReferencesIntro); the label rules stay one click away. */}
        <details className="max-w-2xl text-sm text-zinc-500">
          <summary className="cursor-pointer font-medium text-zinc-700">{t('referencesPanel.labelsHow')}</summary>
          <p className="mt-1">{t('referencesPanel.text3')}</p>
        </details>
      </div>

      <AddReferences room={room} permalinks={permalinks} instagramUsername={instagramUsername} labelCredits={labelCredits} />
      {references.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500">
          {t('referencesPanel.text7')}</p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {references.map((reference) => (
            // The description changes when visual analysis runs; a new key picks it up in the card's state.
            <ReferenceCard key={`${reference.id}:${reference.description}`} reference={reference} />
          ))}
        </ul>
      )}
    </section>
  )
}

/** Imported images arrive without a palette; the browser reads their pixels and saves one, then refreshes once. */
/** Announced after references are added, so a panel outside Brand (Buat's Acuan) reloads its list. */
export const REFERENCES_CHANGED = 'carousely:references-changed'
const announceReferences = () => window.dispatchEvent(new Event(REFERENCES_CHANGED))

interface AddReferencesProps {
  /** How many more references fit in the gallery. */
  room: number
  /** Permalinks already in the gallery. */
  permalinks: Set<string | null>
  instagramUsername: string | null
  labelCredits: number
}

/** The ways to add a reference: upload, cut a grid, own Instagram posts, another account's posts. */
export function AddReferences({ room, permalinks, instagramUsername, labelCredits }: AddReferencesProps) {
  const t = useTranslations('brand')
  const [picker, setPicker] = useState<'instagram' | 'other' | null>(null)
  const [gridFile, setGridFile] = useState<File | null>(null)
  const gridInput = useRef<HTMLInputElement>(null)
  return (
    <>
      <div className="flex flex-wrap items-start gap-2">
        <UploadReferences disabled={room <= 0} />
        <input
          ref={gridInput}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) {
              setGridFile(file)
              setPicker(null)
            }
          }}
        />
        <button data-tour="ref-grid"
          type="button"
          onClick={() => gridInput.current?.click()}
          disabled={room <= 0}
          title={t('referencesPanel.text4')}
          className={BUTTON}
        >
          <Grid2x2 size={16} aria-hidden="true" />
          {t('referencesPanel.text5')}</button>
        {instagramUsername && (
          <button data-tour="ref-akun"
            type="button"
            onClick={() => setPicker(picker === 'instagram' ? null : 'instagram')}
            aria-expanded={picker === 'instagram'}
            className={BUTTON}
          >
            {t('referencesPanel.fromAccount', { username: instagramUsername })}
          </button>
        )}
        <button data-tour="ref-akun"
          type="button"
          onClick={() => setPicker(picker === 'other' ? null : 'other')}
          disabled={room <= 0}
          aria-expanded={picker === 'other'}
          className={BUTTON}
        >
          <UserSearch size={16} aria-hidden="true" />
          {t('referencesPanel.fromOther')}
        </button>
      </div>

      {gridFile && (
        <div className={CARD}>
          <GridReferences
            key={`${gridFile.name}:${gridFile.lastModified}:${gridFile.size}`}
            file={gridFile}
            room={room}
            labelCredits={labelCredits}
            onDone={() => setGridFile(null)}
          />
        </div>
      )}

      {picker === 'instagram' && <OwnPosts room={room} imported={permalinks} onDone={() => setPicker(null)} />}
      {picker === 'other' && <OtherAccountPosts room={room} imported={permalinks} onDone={() => setPicker(null)} />}
    </>
  )
}

function useMissingPalettes(references: BrandReference[]) {
  const router = useRouter()
  const started = useRef(new Set<string>())

  useEffect(() => {
    const missing = references.filter((reference) => reference.palette.length === 0 && !started.current.has(reference.id))
    if (missing.length === 0) return
    for (const reference of missing) started.current.add(reference.id)

    void (async () => {
      let saved = 0
      for (const reference of missing) {
        try {
          // The card's <img> already loaded this URL without CORS, and Storage sends no `Vary: Origin`, so a
          // cached copy would lack Access-Control-Allow-Origin. A fresh request carries Origin and gets it.
          const response = await fetch(reference.images[0].url, { cache: 'no-store' })
          if (!response.ok) continue
          const palette = await paletteFromBlob(await response.blob())
          if (palette.length > 0 && (await updateReferenceAction(reference.id, { palette })) === null) saved += 1
        } catch {
          // Stays without a palette; the next visit tries again.
        }
      }
      if (saved > 0) router.refresh()
    })()
  }, [references, router])
}

/** The upload button with its notices. Buat shows it under its own words. */
export function UploadReferences({ disabled, label, className = BUTTON }: { disabled: boolean; label?: ReactNode; className?: string }) {
  const t = useTranslations('brand')
  const router = useRouter()
  const storageFull = useStorageFull()
  const inputRef = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  async function upload(files: File[]) {
    if (files.length > 2) return uploadGroups(files)
    const failed: string[] = []
    let uploaded = 0
    for (const [index, file] of files.entries()) {
      setProgress(t('referencesPanel.text8', { v0: index + 1, v1: files.length }))
      let failure: string | null
      try {
        const prepared = await toReferenceJpeg(file)
        const formData = new FormData()
        formData.set('file', prepared.blob, 'referensi.jpg')
        formData.set('palette', JSON.stringify(prepared.palette))
        failure = await uploadReferenceAction(formData).catch(() => t('referencesPanel.text9'))
      } catch {
        failure = t('referencesPanel.text10')
      }
      if (storageFull(failure)) {
        // The rest would hit the same wall: stop and offer the cleanup once.
        const left = files.length - index
        failed.push(left === 1 ? t('referencesPanel.text11', { v0: file.name }) : t('referencesPanel.text12', { v0: left }))
        break
      }
      if (failure) failed.push(`${file.name}: ${failure}`)
      else uploaded += 1
    }
    setProgress(null)
    setErrors(failed)
    if (uploaded > 0) { router.refresh(); announceReferences() }
  }

  /**
   * Three or more images become one carousel reference (several when there are more than a group holds): the AI
   * labels each image Cover, Isi or CTA, and the group is saved in that order. If the AI cannot read them, the
   * images are saved in upload order, labelled by position, and the owner can relabel them on the card.
   */
  async function uploadGroups(files: File[]) {
    setErrors([])
    setNotice(null)
    const failed: string[] = []
    let saved = 0
    let unread = 0
    let aiFailure: string | null = null
    for (let start = 0; start < files.length; start += MAX_GROUP_IMAGES) {
      const chunk = files.slice(start, start + MAX_GROUP_IMAGES)
      const prepared: { blob: Blob; palette: string[] }[] = []
      try {
        for (const [index, file] of chunk.entries()) {
          setProgress(t('referencesPanel.groupPreparing', { v0: start + index + 1, v1: files.length }))
          prepared.push(await toReferenceJpeg(file))
        }
      } catch {
        failed.push(t('referencesPanel.text10'))
        break
      }

      const read: (TileDetail | null)[] = prepared.map(() => null)
      for (let from = 0; from < prepared.length; from += CLASSIFY_BATCH) {
        setProgress(t('referencesPanel.groupDetecting'))
        const formData = new FormData()
        try {
          for (const [index, image] of prepared.slice(from, from + CLASSIFY_BATCH).entries()) {
            formData.append('tile', await toPreviewJpeg(image.blob), `referensi-${from + index + 1}.jpg`)
          }
        } catch {
          aiFailure = t('referencesPanel.text16')
          continue
        }
        const response = await classifyGridTilesAction(formData).catch(() => ({ error: t('shared.failed') }))
        if ('error' in response) {
          aiFailure = response.error
          continue
        }
        response.tiles.forEach((tile, index) => {
          read[from + index] = tile && { label: tile.label, description: tile.description.slice(0, DESCRIPTION_MAX_LENGTH) }
        })
      }
      unread += read.filter((tile) => tile === null).length

      const { order, labels } = arrangeGroup(read.map((tile) => tile?.label ?? null))
      const failure = await saveGroup({
        images: order.map((index, position) => ({ blob: prepared[index].blob, label: labels[position] })),
        palette: prepared[order[0]].palette,
        descriptions: order.map((index) => read[index]?.description ?? ''),
        source: 'upload',
        onProgress: (done, total) => setProgress(t('referencesPanel.groupSaving', { v0: done, v1: total })),
        interrupted: t('referencesPanel.text9'),
      })
      if (storageFull(failure)) break
      if (failure) {
        failed.push(failure)
        break
      }
      saved += 1
    }
    setProgress(null)
    setErrors(failed)
    if (saved > 0 && (aiFailure || unread > 0)) {
      setNotice(aiFailure ? t('referencesPanel.groupUnreadAll', { v0: aiFailure }) : t('referencesPanel.groupUnread', { v0: unread }))
    }
    if (saved > 0) { router.refresh(); announceReferences() }
  }

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          event.target.value = ''
          if (files.length > 0) void upload(files)
        }}
      />
      <button data-tour="ref-unggah"
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={disabled || progress !== null}
        className={className}
      >
        <ImagePlus size={16} className="shrink-0" aria-hidden="true" />
        {progress ?? label ?? t('referencesPanel.text13')}
      </button>
      {notice && <Notice tone="warning">{notice}</Notice>}
      {errors.length > 0 && (
        <ul role="alert" className="space-y-0.5 text-sm text-red-700">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface GroupToSave {
  /** In carousel order, each with its label. */
  images: { blob: Blob; label: ReferenceLabel }[]
  palette: string[]
  /** One per image, '' where there is none; saved as the group's description. */
  descriptions: string[]
  source: 'upload' | 'grid'
  onProgress: (done: number, total: number) => void
  /** Message for a request that never came back. */
  interrupted: string
}

/**
 * Saves one reference group one image per request, so a big carousel stays under the server's request size
 * limit: the first image starts the group, the rest are added after it. A group that fails halfway is deleted
 * again, so the gallery never keeps half a carousel. Null when it worked, else the message to show.
 */
async function saveGroup({ images, palette, descriptions, source, onProgress, interrupted }: GroupToSave): Promise<string | null> {
  const lines = descriptions.flatMap((description, position) => (description.trim() ? [`Slide ${position + 1}: ${description.trim()}`] : []))
  const first = new FormData()
  first.append('file', images[0].blob, 'referensi-1.jpg')
  first.append('label', images[0].label)
  first.set('palette', JSON.stringify(palette))
  first.set('source', source)
  if (lines.length > 0) first.set('description', lines.join('\n').slice(0, DESCRIPTION_MAX_LENGTH))
  onProgress(1, images.length)
  const started = await startReferenceGroupAction(first).catch(() => ({ error: interrupted }))
  if ('error' in started) return started.error

  for (const [position, image] of images.entries()) {
    if (position === 0) continue
    onProgress(position + 1, images.length)
    const formData = new FormData()
    formData.append('file', image.blob, `referensi-${position + 1}.jpg`)
    formData.append('label', image.label)
    const failure = await appendReferenceImageAction(started.id, formData).catch(() => interrupted)
    if (failure) {
      await deleteReferenceAction(started.id).catch(() => null)
      return failure
    }
  }
  return null
}

/** Width of the copies sent for AI labelling: the server shrinks them to 640 px anyway, and a small batch fits one request. */
const PREVIEW_WIDTH = 640

async function toPreviewJpeg(blob: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, PREVIEW_WIDTH / bitmap.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas tidak tersedia di browser ini')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const preview = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8))
  if (!preview) throw new Error('Gambar gagal dikonversi ke JPEG')
  return preview
}

/** Tiles per classifyGridTilesAction call: one AI batch, so each call costs one batch's credits. */
const CLASSIFY_BATCH = 12

interface TileDetail {
  label: ReferenceLabel
  description: string
  /** What the AI did with the tile: read it, or could not. */
  ai?: 'read' | 'unread'
}

const EMPTY_DETAIL: TileDetail = { label: 'single', description: '' }

/** A grid picture cut into designs, added together as one reference (like a carousel), each with its own label. */
function GridReferences({
  file,
  room,
  labelCredits,
  onDone,
}: {
  file: File
  room: number
  labelCredits: number
  onDone: () => void
}) {
  const t = useTranslations('brand')
  const router = useRouter()
  const storageFull = useStorageFull()
  const [details, setDetails] = useState<Record<string, TileDetail>>({})
  const [progress, setProgress] = useState<{
    task: 'detect' | 'add'
    text: string
  } | null>(null)
  const [errors, setErrors] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  const detailOf = (tile: GridTile) => details[tile.key] ?? EMPTY_DETAIL
  const update = (tile: GridTile, change: Partial<TileDetail>) =>
    setDetails((previous) => ({
      ...previous,
      [tile.key]: { ...(previous[tile.key] ?? EMPTY_DETAIL), ...change },
    }))

  async function detect({ tiles, crop }: GridSelection) {
    setErrors([])
    setNotice(null)
    const found: Record<string, TileDetail> = {}
    let failure: string | null = null
    try {
      for (let start = 0; start < tiles.length; start += CLASSIFY_BATCH) {
        const batch = tiles.slice(start, start + CLASSIFY_BATCH)
        setProgress({
          task: 'detect',
          text:
            tiles.length > CLASSIFY_BATCH
              ? t('referencesPanel.text14', { v0: start + 1, v1: start + batch.length, v2: tiles.length })
              : t('referencesPanel.text15'),
        })
        const formData = new FormData()
        for (const tile of batch) formData.append('tile', await toPreviewJpeg((await crop(tile)).blob), `potongan-${tile.index + 1}.jpg`)
        const response = await classifyGridTilesAction(formData).catch(() => ({
          error: t('shared.failed'),
        }))
        if ('error' in response) {
          failure = response.error
          break
        }
        batch.forEach((tile, index) => {
          const read = response.tiles[index]
          found[tile.key] = read
            ? {
                label: read.label,
                description: read.description.slice(0, DESCRIPTION_MAX_LENGTH),
                ai: 'read',
              }
            : { ...(details[tile.key] ?? EMPTY_DETAIL), ai: 'unread' }
        })
      }
    } catch {
      failure = t('referencesPanel.text16')
    }
    setDetails((previous) => ({ ...previous, ...found }))
    setProgress(null)
    if (failure) setErrors([failure])
    const unread = Object.values(found).filter((detail) => detail.ai === 'unread').length
    if (unread > 0) setNotice(t('referencesPanel.text17', { v0: unread }))
  }

  async function add({ tiles, crop, markAdded }: GridSelection) {
    setErrors([])
    setNotice(null)
    setProgress({ task: 'add', text: t('referencesPanel.text18', { v0: tiles.length }) })
    let failure: string | null
    try {
      const prepared: { blob: Blob; palette: string[] }[] = []
      for (const tile of tiles) prepared.push(await crop(tile))
      failure = await saveGroup({
        images: tiles.map((tile, position) => ({ blob: prepared[position].blob, label: detailOf(tile).label })),
        palette: prepared[0].palette,
        descriptions: tiles.map((tile) => detailOf(tile).description),
        source: 'grid',
        onProgress: (done, total) => setProgress({ task: 'add', text: t('referencesPanel.groupSaving', { v0: done, v1: total }) }),
        interrupted: t('referencesPanel.text9'),
      })
    } catch {
      failure = t('referencesPanel.text16')
    }
    setProgress(null)
    setErrors(failure && !storageFull(failure) ? [failure] : [])
    if (failure) return
    markAdded(tiles)
    router.refresh()
    announceReferences()
    onDone()
  }

  const busy = progress !== null

  return (
    <div className="space-y-3">
      <GridSplitter
        file={file}
        maxSelectable={room <= 0 ? 0 : MAX_GROUP_IMAGES}
        limitHint={
          room <= 0
            ? t('referencesPanel.text19')
            : t('referencesPanel.text20', { v0: MAX_GROUP_IMAGES })
        }
        busy={busy}
        onCancel={onDone}
        renderTile={(tile) => {
          const detail = detailOf(tile)
          return (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs text-zinc-500">
                {t('referencesPanel.text21')}<select
                  value={detail.label}
                  onChange={(event) =>
                    update(tile, {
                      label: event.target.value as ReferenceLabel,
                    })
                  }
                  disabled={busy}
                  className="rounded-md border border-zinc-200 bg-white px-1.5 py-1 text-xs text-zinc-900"
                >
                  {LABEL_ORDER.map((label) => (
                    <option key={label} value={label}>
                      {t(`referenceLabels.${label}`)}
                    </option>
                  ))}
                </select>
                {detail.ai === 'read' && (
                  <span className="inline-flex items-center gap-0.5 text-[11px] text-primary">
                    <Sparkles size={11} aria-hidden="true" />
                    {t('referencesPanel.text22')}</span>
                )}
              </label>
              <label className="block space-y-1">
                <span className="sr-only">{t('referencesPanel.cropDescription', { number: tile.index + 1 })}</span>
                <textarea
                  value={detail.description}
                  onChange={(event) => update(tile, { description: event.target.value })}
                  disabled={busy}
                  rows={3}
                  maxLength={DESCRIPTION_MAX_LENGTH}
                  placeholder={
                    detail.ai === 'unread' ? t('referencesPanel.text24') : t('referencesPanel.text25')
                  }
                  className={`${FIELD} px-2 py-1.5 text-xs`}
                />
              </label>
            </div>
          )
        }}
      >
        {(selection) => {
          const count = selection.tiles.length
          const batches = Math.ceil(count / CLASSIFY_BATCH)
          return (
            <>
              <button
                type="button"
                onClick={() => void add(selection)}
                disabled={busy || count === 0}
                className={PRIMARY_BUTTON}
              >
                {progress?.task === 'add' ? progress.text : t('referencesPanel.text26', { v0: count })}
              </button>
              <button
                type="button"
                onClick={() => void detect(selection)}
                disabled={busy || count === 0}
                title={t('referencesPanel.text27', { v0: batches * labelCredits })}
                className={BUTTON}
              >
                <Sparkles size={16} aria-hidden="true" className={progress?.task === 'detect' ? 'animate-pulse' : ''} />
                {progress?.task === 'detect' ? progress.text : t('referencesPanel.text28')}
              </button>
              {count > 0 && (
                <span className="text-xs text-zinc-500">
                  {t('referencesPanel.optionalCredits', { count: batches * labelCredits })}</span>
              )}
            </>
          )
        }}
      </GridSplitter>
      {notice && <Notice tone="warning">{notice}</Notice>}
      {errors.length > 0 && (
        <ul role="alert" className="space-y-0.5 text-sm text-red-700">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

interface PickerProps {
  /** How many more references fit in the gallery. */
  room: number
  /** Permalinks already in the gallery. */
  imported: Set<string | null>
  onDone: () => void
}

export function OwnPosts({ room, imported, onDone }: PickerProps) {
  const t = useTranslations('brand')
  const [result, setResult] = useState<PostsResult | null>(null)

  useEffect(() => {
    let active = true
    listOwnPostsAction()
      .catch((): PostsResult => ({ error: t('shared.failed') }))
      .then((response) => active && setResult(response))
    return () => {
      active = false
    }
  }, [t])

  if (!result) return <LoadingState variant="gallery" label={t('referencesPanel.text31')} />
  if ('error' in result) return <Notice tone="error">{result.error}</Notice>
  return <PostPicker result={result} source="instagram" room={room} imported={imported} onDone={onDone} />
}

/** Another public account's posts, scraped on the server (Apify) from a pasted profile link or @username. */
export function OtherAccountPosts({ room, imported, onDone }: PickerProps) {
  const t = useTranslations('brand')
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState<string | null>(null)
  const [result, setResult] = useState<PostsResult | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const value = input.trim()
    if (!value || loading) return
    setResult(null)
    setLoading(value.replace(/^.*instagram\.com\//i, '').replace(/^@/, '').split(/[/?#]/)[0] || value)
    const response = await listProfilePostsAction(value).catch((): PostsResult => ({ error: t('shared.failed') }))
    setLoading(null)
    setResult(response)
  }

  return (
    <>
      <form onSubmit={submit} className={CARD}>
        <label className={LABEL}>
          <span>{t('referencesPanel.otherInput')}</span>
          <input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            disabled={loading !== null}
            placeholder={t('referencesPanel.otherPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            maxLength={200}
            className={FIELD}
          />
        </label>
        <p className="text-xs text-zinc-500">{t('referencesPanel.otherHint')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={loading !== null || !input.trim()} className={PRIMARY_BUTTON}>
            {t('referencesPanel.otherSubmit')}
          </button>
          <button type="button" onClick={onDone} disabled={loading !== null} className={BUTTON}>
            {t('referencesPanel.text40')}
          </button>
        </div>
        {loading !== null && (
          <p aria-hidden="true" className="text-sm text-zinc-500">
            {t('referencesPanel.otherLoading', { username: loading })}
          </p>
        )}
        {result && 'error' in result && <Notice tone="error">{result.error}</Notice>}
      </form>
      {loading !== null && <LoadingState variant="gallery" label={t('referencesPanel.otherLoading', { username: loading })} />}
      {result && !('error' in result) && (
        <PostPicker
          key={result.account.username}
          result={result}
          source="discovery"
          room={room}
          imported={imported}
          onDone={onDone}
        />
      )}
    </>
  )
}

interface PostPickerProps extends PickerProps {
  result: Extract<PostsResult, { posts: InstagramPost[] }>
  /** Where the imported references say they came from. */
  source: 'instagram' | 'discovery'
}

function PostPicker({ result, source, room, imported, onDone }: PostPickerProps) {
  const locale = useLocale()
  const t = useTranslations('brand')
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const storageFull = useStorageFull()
  const { account, posts } = result
  const limit = Math.min(MAX_IMPORT, room)

  function toggle(id: string) {
    setSelected((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else if (next.size < limit) next.add(id)
      return next
    })
  }

  async function importSelected() {
    setPending(true)
    const items = posts
      .filter((post) => selected.has(post.id))
      .map((post) => ({ imageUrls: post.images, permalink: post.permalink, source, sourceLabel: `@${account.username}` }))
    const response = await importReferencesAction(items).catch(() => ({ error: t('shared.failed') }))
    setPending(false)
    if ('error' in response) {
      setErrors(storageFull(response.error) ? [] : [response.error])
      return
    }
    setErrors(response.failed)
    announceReferences()
    if (response.failed.length === 0) onDone()
    else setSelected(new Set())
  }

  return (
    <div className={CARD}>
      <div className="space-y-0.5 text-sm">
        <p className="font-medium text-zinc-900">
          @{account.username}
          {account.name && <span className="font-normal text-zinc-500"> · {account.name}</span>}
          {account.followersCount !== null && (
            <span className="font-normal text-zinc-500"> · {account.followersCount.toLocaleString(intlLocale(locale))} {t('referencesPanel.text32')}</span>
          )}
        </p>
        {account.biography && <p className="line-clamp-2 whitespace-pre-line text-zinc-500">{account.biography}</p>}
      </div>
      {posts.length === 0 ? (
        <p className="text-sm text-zinc-500">{t('referencesPanel.text33')}</p>
      ) : (
        <>
          <p className="text-sm text-zinc-500">
            {t('referencesPanel.selectPosts', { count: limit })}</p>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {posts.map((post) => {
              const done = imported.has(post.permalink)
              const checked = selected.has(post.id)
              return (
                <li key={post.id}>
                  <button
                    type="button"
                    onClick={() => toggle(post.id)}
                    disabled={done || pending}
                    aria-pressed={checked}
                    title={post.caption.slice(0, 120)}
                    className={`relative block w-full overflow-hidden rounded-lg border-2 ${checked ? 'border-zinc-900' : 'border-transparent'} disabled:opacity-40`}
                  >
                    <ExternalImage src={post.imageUrl} className="aspect-square w-full object-cover" />
                    {checked && (
                      <span className="absolute top-1.5 right-1.5 rounded-full bg-zinc-900 p-0.5 text-white">
                        <Check size={14} aria-hidden="true" />
                      </span>
                    )}
                    {post.isCarousel && !done && (
                      <span className="absolute top-1.5 left-1.5 rounded bg-zinc-900/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
                        {t('referencesPanel.carouselCount', { count: post.images.length })}
                      </span>
                    )}
                    {done && (
                      <span className="absolute inset-x-0 bottom-0 bg-white/90 py-0.5 text-center text-xs text-zinc-700">
                        {t('referencesPanel.text37')}</span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={importSelected} disabled={pending || selected.size === 0} className={PRIMARY_BUTTON}>
              {pending ? t('referencesPanel.text38') : t('referencesPanel.text39', { v0: selected.size })}
            </button>
            <button type="button" onClick={onDone} className={BUTTON}>
              {t('referencesPanel.text40')}</button>
          </div>
        </>
      )}
      {room <= 0 && <Notice tone="warning">{t('referencesPanel.text19')}</Notice>}
      {errors.length > 0 && (
        <ul role="alert" className="space-y-0.5 text-sm text-red-700">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ReferenceCard({ reference }: { reference: BrandReference }) {
  const t = useTranslations('brand')
  const [note, setNote] = useState(reference.note)
  const [saved, setSaved] = useState({ note: reference.note })
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function persist(field: 'note', value: string) {
    if (value.trim() === saved[field]) return
    const failure = await updateReferenceAction(reference.id, { [field]: value }).catch(() => t('shared.failed'))
    setError(failure)
    if (!failure) setSaved((previous) => ({ ...previous, [field]: value.trim() }))
  }

  async function remove() {
    const slides = reference.images.length > 1 ? t('referencesPanel.text41', { v0: reference.images.length }) : ''
    if (!(await confirmDialog({
      title: t('referencesPanel.text42'),
      description: slides ? t('referencesPanel.text43', { v0: reference.images.length }) : t('referencesPanel.text44'),
      confirmLabel: t('referencesPanel.text45'),
      tone: 'danger',
    }))) return
    setPending(true)
    setError(await deleteReferenceAction(reference.id).catch(() => t('shared.failed')))
    setPending(false)
  }

  return (
    <li className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <ReferenceSlides images={reference.images} />
      <div className="space-y-3 p-3">
        <div className="flex items-center justify-between gap-2 text-xs text-zinc-500">
          <span className="truncate">
            {t(`sources.${reference.source}`)}
            {reference.sourceLabel && reference.sourceLabel !== SOURCE_LABELS[reference.source] && ` · ${reference.sourceLabel === 'Potongan grid' ? t('sources.grid') : reference.sourceLabel}`}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {reference.permalink && (
              <a
                href={reference.permalink}
                target="_blank"
                rel="noreferrer"
                aria-label={t('referencesPanel.text46')}
                className="rounded p-1 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
            <button
              type="button"
              onClick={remove}
              disabled={pending}
              aria-label={t('referencesPanel.text47')}
              className="rounded p-1 hover:bg-zinc-100 hover:text-red-600"
            >
              <Trash2 size={14} aria-hidden="true" />
            </button>
          </span>
        </div>
        {reference.palette.length > 0 ? (
          <div className="flex gap-1">
            {reference.palette.map((hex) => (
              <span key={hex} title={hex} className="h-5 flex-1 rounded border border-zinc-200" style={{ backgroundColor: hex }} />
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-400">{t('referencesPanel.text48')}</p>
        )}
        <label className={LABEL}>
          <span className="text-xs">{t('referencesPanel.text49')}</span>
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            onBlur={() => void persist('note', note)}
            rows={2}
            maxLength={NOTE_MAX_LENGTH}
            placeholder={t('referencesPanel.text50')}
            className={FIELD}
          />
        </label>
        {error && <Notice tone="error">{error}</Notice>}
      </div>
    </li>
  )
}

const LABEL_ORDER = Object.keys(REFERENCE_LABELS) as ReferenceLabel[]

/**
 * A group's slides as a swipeable strip, one per view, each with its label; the select under it changes the
 * visible slide’s label, also for a one-image group.
 */
function ReferenceSlides({ images }: { images: BrandReference['images'] }) {
  const t = useTranslations('brand')
  const strip = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(0)
  const [labels, setLabels] = useState(() => images.map((image) => image.label))
  const [error, setError] = useState<string | null>(null)
  const many = images.length > 1

  function show(index: number) {
    const target = Math.max(0, Math.min(images.length - 1, index))
    const element = strip.current
    if (element) element.scrollTo({ left: target * element.clientWidth, behavior: 'smooth' })
    setCurrent(target)
  }

  async function relabel(label: ReferenceLabel) {
    const previous = labels[current]
    setLabels((list) => list.map((item, index) => (index === current ? label : item)))
    const failure = await setReferenceLabelAction(images[current].id, label).catch(() => t('shared.failed'))
    setError(failure)
    if (failure) setLabels((list) => list.map((item, index) => (index === current ? previous : item)))
  }

  return (
    <div>
      <div className="relative">
        <div
          ref={strip}
          onScroll={(event) => {
            const element = event.currentTarget
            setCurrent(Math.round(element.scrollLeft / Math.max(1, element.clientWidth)))
          }}
          className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]"
        >
          {images.map((image, index) => (
            <div key={image.id} className="relative w-full shrink-0 snap-start">
              <MediaImage src={image.url} className="aspect-square w-full bg-zinc-100 object-cover" />
              {many && (
                <span className="absolute top-2 left-2 rounded bg-zinc-900/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  {t(`referenceLabels.${labels[index]}`)} · {index + 1}/{images.length}
                </span>
              )}
            </div>
          ))}
        </div>
        {many && current > 0 && (
          <button
            type="button"
            onClick={() => show(current - 1)}
            aria-label={t('referencesPanel.text53')}
            className="absolute top-1/2 left-2 -translate-y-1/2 rounded-full bg-white/90 p-1 text-zinc-700 shadow hover:bg-white"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
        )}
        {many && current < images.length - 1 && (
          <button
            type="button"
            onClick={() => show(current + 1)}
            aria-label={t('referencesPanel.text54')}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-full bg-white/90 p-1 text-zinc-700 shadow hover:bg-white"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 border-b border-zinc-100 px-3 py-2">
        <label className="flex items-center gap-2 text-xs text-zinc-500">
          {many ? t('referencesPanel.text55', { v0: current + 1 }) : t('referencesPanel.text21')}
          <select
            value={labels[current]}
            onChange={(event) => void relabel(event.target.value as ReferenceLabel)}
            className="rounded-md border border-zinc-200 bg-white px-1.5 py-1 text-xs text-zinc-900"
          >
            {LABEL_ORDER.map((label) => (
              <option key={label} value={label}>
                {t(`referenceLabels.${label}`)}
              </option>
            ))}
          </select>
        </label>
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
    </div>
  )
}
