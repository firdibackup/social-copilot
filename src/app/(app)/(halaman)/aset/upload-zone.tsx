'use client'

import { useTranslations } from 'next-intl'

import { ImageDown, ImagePlus, LoaderCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { isStorageFull, showStorageFullDialog } from '@/components/storage-full'
import type { AssetGroup } from '@/lib/assets'
import { UPLOAD_LIMITS } from '@/lib/video/options'
import { importPhotoFromUrlAction } from './actions'
import type { PhotoChoice, PhotoQueue } from './photo-queue'
import { FIELD, SECONDARY_BUTTON } from './ui'

interface UploadZoneProps {
  creditCost: number
  groups: AssetGroup[]
  /** Preselected product, from the product filter. */
  defaultGroupId: string | null
  photos: PhotoQueue
  take: (files: readonly File[], photo: PhotoChoice) => void
}

/** Drop or pick photos, optionally straight into a product, and have AI tag them afterwards. */
export function UploadZone({ groups, defaultGroupId, creditCost, photos, take }: UploadZoneProps) {
  const t = useTranslations('assets')
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const id = useId()
  const [groupId, setGroupId] = useState(defaultGroupId ?? '')
  const [autoTag, setAutoTag] = useState(true)
  const [dragging, setDragging] = useState(false)
  const [address, setAddress] = useState('')
  const [fetching, setFetching] = useState(false)
  const [fromUrl, setFromUrl] = useState<{ error: string | null; done: string | null }>({ error: null, done: null })

  const [lastDefault, setLastDefault] = useState(defaultGroupId)
  if (lastDefault !== defaultGroupId) {
    setLastDefault(defaultGroupId)
    setGroupId(defaultGroupId ?? '')
  }

  const send = (files: readonly File[]) => { if (files.length) take(files, { groupId, autoTag }) }

  async function fetchPhoto(event: FormEvent) {
    event.preventDefault()
    if (fetching || !address.trim()) return
    setFromUrl({ error: null, done: null })
    setFetching(true)
    const result = await importPhotoFromUrlAction(address, groupId).catch(() => ({ error: t('uploadZone.text5') }))
    setFetching(false)
    if ('error' in result) {
      setFromUrl({ error: result.error, done: null })
      if (isStorageFull(result.error)) void showStorageFullDialog((href) => router.push(href))
      return
    }
    setAddress('')
    setFromUrl({ error: null, done: t('fromUrl.done') })
    router.refresh()
    if (autoTag) void photos.tagLater(result.asset.id)
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    send([...event.dataTransfer.files])
  }

  return (
    <section data-tour="aset-unggah" aria-label={t('uploadZone.text7')} className="space-y-2">
      <div
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={`flex flex-col gap-3 rounded-xl border-2 border-dashed p-4 transition-colors sm:flex-row sm:items-center ${
          dragging ? 'border-accent bg-accent-soft' : 'border-zinc-300 bg-zinc-50/60'
        }`}
      >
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
            send(files)
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-deep"
        >
          <ImagePlus size={16} aria-hidden="true" />
          {t('uploadZone.text7')}
        </button>
        <p className="text-sm text-ink-muted">{t('uploadZone.text8', { megabytes: UPLOAD_LIMITS.image.bytes / 1024 / 1024 })}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:ml-auto">
          <label htmlFor={`${id}-produk`} className="flex items-center gap-2 text-sm text-ink">
            <span className="shrink-0">{t('uploadZone.text9')}</span>
            <select
              id={`${id}-produk`}
              value={groupId}
              onChange={(event) => setGroupId(event.target.value)}
              className={`${FIELD} max-w-48 min-h-9`}
            >
              <option value="">{t('uploadZone.text10')}</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.title}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={autoTag}
              onChange={(event) => setAutoTag(event.target.checked)}
              className="size-4 accent-teal-700"
            />
            {t('uploadZone.text11')}<span className="text-xs text-ink-muted">{t('uploadZone.creditCost', { count: creditCost })}</span>
          </label>
        </div>
      </div>
      <form onSubmit={fetchPhoto} className="rounded-xl border border-hairline bg-paper p-4">
        <label htmlFor={`${id}-alamat`} className="block text-sm font-medium text-ink">{t('fromUrl.label')}</label>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input
            id={`${id}-alamat`}
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={address}
            disabled={fetching}
            placeholder={t('fromUrl.placeholder')}
            aria-describedby={`${id}-alamat-petunjuk`}
            aria-invalid={fromUrl.error !== null}
            onChange={(event) => {
              setAddress(event.target.value)
              setFromUrl({ error: null, done: null })
            }}
            className={`${FIELD} min-w-0 sm:flex-1`}
          />
          <button type="submit" disabled={fetching || !address.trim()} className={`${SECONDARY_BUTTON} shrink-0`}>
            {fetching ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ImageDown size={16} aria-hidden="true" />}
            {fetching ? t('fromUrl.busy') : t('fromUrl.button')}
          </button>
        </div>
        <p id={`${id}-alamat-petunjuk`} className="mt-2 text-xs text-ink-muted">{t('fromUrl.hint')}</p>
        {fromUrl.error && <p role="alert" className="mt-2 text-sm text-red-700">{fromUrl.error}</p>}
        {fromUrl.done && <p role="status" className="mt-2 text-sm text-emerald-700">{fromUrl.done}</p>}
      </form>
      {photos.tagging && <p role="status" className="flex items-center gap-2 text-sm text-ink-muted"><LoaderCircle size={14} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />{t('uploadZone.text4')}</p>}
      {photos.notes.error && <p role="alert" className="text-sm text-red-700">{photos.notes.error}</p>}
      {photos.notes.tags && <p role="alert" className="text-sm text-amber-700">{photos.notes.tags}</p>}
    </section>
  )
}
