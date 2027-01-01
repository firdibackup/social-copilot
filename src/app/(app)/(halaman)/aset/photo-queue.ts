'use client'

import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useRef, useState, useTransition } from 'react'
import { isStorageFull, showStorageFullDialog } from '@/components/storage-full'
import { prepareAndUpload } from '@/components/upload-button'
import type { Asset } from '@/lib/assets'
import { UPLOAD_LIMITS } from '@/lib/video/options'
import { tagAssetsAction } from './actions'
import { INITIAL_STATE } from './ui'

/** A photo on its way: shown in the grid until the page lists the stored one (`assetId`). */
export interface PhotoRow { key: number; file: File; state: 'waiting' | 'sending' | 'done'; error: string | null; assetId: string | null }

export interface PhotoChoice { groupId: string; autoTag: boolean }

/** Uploads photos one after another, then has AI tag them if asked. `listed`: the photos the page shows. */
export function usePhotoQueue(listed: readonly Asset[]) {
  const t = useTranslations('assets')
  const common = useTranslations('common')
  const router = useRouter()
  const [rows, setRows] = useState<readonly PhotoRow[]>([])
  const [tagging, setTagging] = useState(false)
  const [refreshing, startRefresh] = useTransition()
  /** What is not about one photo: no room for the rest, or no tags. */
  const [notes, setNotes] = useState<{ error: string | null; tags: string | null }>({ error: null, tags: null })
  const count = useRef(0)
  const queue = useRef(Promise.resolve())

  // The stored photo takes the place of its tile. Dropped for good: deleting that photo must not bring the tile back.
  const stored = new Set(listed.map((asset) => asset.id))
  if (rows.some((row) => row.assetId && stored.has(row.assetId))) setRows(rows.filter((row) => !row.assetId || !stored.has(row.assetId)))

  const change = (key: number, next: Partial<PhotoRow>) => setRows((before) => before.map((row) => row.key === key ? { ...row, ...next } : row))
  const dismiss = (key: number) => setRows((before) => before.filter((row) => row.key !== key))

  async function tag(ids: readonly string[]) {
    setTagging(true)
    const data = new FormData()
    for (const id of ids) data.append('id', id)
    const tagged = await tagAssetsAction(INITIAL_STATE, data).catch(() => ({ error: t('uploadZone.text5') }))
    setTagging(false)
    setNotes((before) => ({ ...before, tags: tagged.error ? t('uploadZone.text6', { v0: tagged.error }) : null }))
    startRefresh(() => router.refresh())
  }

  async function run(batch: readonly PhotoRow[], { groupId, autoTag }: PhotoChoice) {
    const done: string[] = []
    for (const [index, { key, file }] of batch.entries()) {
      change(key, { state: 'sending' })
      const result = await prepareAndUpload(file, groupId || undefined)
      if ('asset' in result) {
        done.push(result.asset.id)
        change(key, { state: 'done', assetId: result.asset.id })
      } else if (isStorageFull(result.error)) {
        // The rest would hit the same wall: stop, say it once, and offer the cleanup.
        const left = batch.slice(index)
        setRows((before) => before.filter((row) => !left.some((one) => one.key === row.key)))
        setNotes((before) => ({ ...before, error: left.length === 1 ? t('uploadZone.text2', { v0: file.name }) : t('uploadZone.text3', { v0: left.length }) }))
        void showStorageFullDialog((href) => router.push(href))
        break
      } else change(key, { error: result.error })
    }
    if (!done.length) return
    startRefresh(() => router.refresh())
    if (autoTag) await tag(done)
  }

  function send(files: readonly File[], choice: PhotoChoice) {
    const batch = files.map((file): PhotoRow => ({ key: ++count.current, file, state: 'waiting', error: file.size > UPLOAD_LIMITS.image.bytes ? common('upload.tooBig') : null, assetId: null }))
    setRows((before) => [...before.filter((row) => !row.error), ...batch])
    setNotes({ error: null, tags: null })
    queue.current = queue.current.then(() => run(batch.filter((row) => !row.error), choice))
  }

  /** For a photo that came in another way, by its address. */
  const tagLater = (id: string) => { queue.current = queue.current.then(() => tag([id])) }

  /** Something is under way, the page's reading of it included. */
  const busy = tagging || refreshing || rows.some((row) => !row.error && row.state !== 'done')

  return { rows, busy, tagging, notes, send, dismiss, tagLater }
}

export type PhotoQueue = ReturnType<typeof usePhotoQueue>
