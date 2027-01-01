'use client'

import { useTranslations } from 'next-intl'

import { ImageDown, ImagePlus, LoaderCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { isStorageFull, showStorageFullDialog } from '@/components/storage-full'
import { prepareAndUpload } from '@/components/upload-button'
import type { AssetGroup } from '@/lib/assets'
import { importPhotoFromUrlAction, tagAssetsAction } from './actions'
import { FIELD, INITIAL_STATE, SECONDARY_BUTTON } from './ui'

interface UploadZoneProps {
  creditCost: number
  groups: AssetGroup[]
  /** Preselected product, from the product filter. */
  defaultGroupId: string | null
}

/** Drop or pick photos, optionally straight into a product, and have AI tag them afterwards. */
export function UploadZone({ groups, defaultGroupId, creditCost }: UploadZoneProps) {
  const t = useTranslations('assets')
  const router = useRouter()
  const inputRef = useRef<HTMLInputElement>(null)
  const id = useId()
  const [groupId, setGroupId] = useState(defaultGroupId ?? '')
  const [autoTag, setAutoTag] = useState(true)
  const [dragging, setDragging] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [messages, setMessages] = useState<{ errors: string[]; note: string | null }>({ errors: [], note: null })
  const [address, setAddress] = useState('')
  const [fetching, setFetching] = useState(false)
  const [fromUrl, setFromUrl] = useState<{ error: string | null; done: string | null }>({ error: null, done: null })

  const [lastDefault, setLastDefault] = useState(defaultGroupId)
  if (lastDefault !== defaultGroupId) {
    setLastDefault(defaultGroupId)
    setGroupId(defaultGroupId ?? '')
  }

  async function upload(files: File[]) {
    const images = files.filter((file) => file.type.startsWith('image/'))
    if (images.length === 0) return
    const uploaded: string[] = []
    const errors: string[] = []
    for (const [index, file] of images.entries()) {
      setProgress(t('uploadZone.text1', { v0: index + 1, v1: images.length }))
      const result = await prepareAndUpload(file, groupId || undefined)
      if ('asset' in result) uploaded.push(result.asset.id)
      else if (isStorageFull(result.error)) {
        // The rest would hit the same wall: stop, say it once, and offer the cleanup.
        const left = images.length - index
        errors.push(left === 1 ? t('uploadZone.text2', { v0: file.name }) : t('uploadZone.text3', { v0: left }))
        void showStorageFullDialog((href) => router.push(href))
        break
      } else errors.push(`${file.name}: ${result.error}`)
    }

    const note = await tag(uploaded)
    setProgress(null)
    setMessages({ errors, note })
    if (uploaded.length > 0) router.refresh()
  }

  /** What went wrong with the tags, if they were asked for. */
  async function tag(ids: string[]): Promise<string | null> {
    if (ids.length === 0 || !autoTag) return null
    setProgress(t('uploadZone.text4'))
    const data = new FormData()
    for (const assetId of ids) data.append('id', assetId)
    const tagged = await tagAssetsAction(INITIAL_STATE, data).catch(() => ({ error: t('uploadZone.text5'), success: null }))
    return tagged.error ? t('uploadZone.text6', { v0: tagged.error }) : null
  }

  async function fetchPhoto(event: FormEvent) {
    event.preventDefault()
    if (busy || !address.trim()) return
    setFromUrl({ error: null, done: null })
    setMessages({ errors: [], note: null })
    setFetching(true)
    setProgress(t('fromUrl.busy'))
    const result = await importPhotoFromUrlAction(address, groupId).catch(() => ({ error: t('uploadZone.text5') }))
    setFetching(false)
    if ('error' in result) {
      setProgress(null)
      setFromUrl({ error: result.error, done: null })
      if (isStorageFull(result.error)) void showStorageFullDialog((href) => router.push(href))
      return
    }
    setAddress('')
    setFromUrl({ error: null, done: t('fromUrl.done') })
    router.refresh()
    const note = await tag([result.asset.id])
    setProgress(null)
    setMessages({ errors: [], note })
    if (autoTag) router.refresh()
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    if (progress === null) void upload(Array.from(event.dataTransfer.files))
  }

  const busy = progress !== null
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
            if (files.length > 0) void upload(files)
          }}
        />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-deep disabled:opacity-60"
        >
          <ImagePlus size={16} aria-hidden="true" />
          {fetching ? t('uploadZone.text7') : progress ?? t('uploadZone.text7')}
        </button>
        <p className="hidden text-sm text-ink-muted lg:block">{t('uploadZone.text8')}</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:ml-auto">
          <label htmlFor={`${id}-produk`} className="flex items-center gap-2 text-sm text-ink">
            <span className="shrink-0">{t('uploadZone.text9')}</span>
            <select
              id={`${id}-produk`}
              value={groupId}
              disabled={busy}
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
              disabled={busy}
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
            disabled={busy}
            placeholder={t('fromUrl.placeholder')}
            aria-describedby={`${id}-alamat-petunjuk`}
            aria-invalid={fromUrl.error !== null}
            onChange={(event) => {
              setAddress(event.target.value)
              setFromUrl({ error: null, done: null })
            }}
            className={`${FIELD} min-w-0 sm:flex-1`}
          />
          <button type="submit" disabled={busy || !address.trim()} className={`${SECONDARY_BUTTON} shrink-0`}>
            {fetching ? <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <ImageDown size={16} aria-hidden="true" />}
            {fetching ? t('fromUrl.busy') : t('fromUrl.button')}
          </button>
        </div>
        <p id={`${id}-alamat-petunjuk`} className="mt-2 text-xs text-ink-muted">{t('fromUrl.hint')}</p>
        {fromUrl.error && <p role="alert" className="mt-2 text-sm text-red-700">{fromUrl.error}</p>}
        {fromUrl.done && <p role="status" className="mt-2 text-sm text-emerald-700">{fromUrl.done}</p>}
      </form>
      {(messages.errors.length > 0 || messages.note) && (
        <ul role="alert" className="space-y-0.5 text-sm text-red-700">
          {messages.errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
          {messages.note && <li className="text-amber-700">{messages.note}</li>}
        </ul>
      )}
    </section>
  )
}
