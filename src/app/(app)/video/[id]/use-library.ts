'use client'

import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { confirmDialog } from '@/components/confirm-dialog'
import { errorCode, followMedia, uploadVideoFile, videoApi } from '@/lib/video/client'
import type { VideoErrorCode, VideoMedia } from '@/lib/video/options'
import type { PanelId } from './editor-context'

export type Place = 'mine' | 'aset'
export interface Sending { key: number; from: PanelId; name: string; share: number; error: VideoErrorCode | null }

/** The owner's files: what is in them, what is being uploaded, and whether there is room for more. */
export interface Library {
  /** Newest first; null until `load` has answered. */
  mine: readonly VideoMedia[] | null
  aset: readonly VideoMedia[] | null
  /** Asks once; a failed one may be asked again. */
  load: (place: Place) => void
  find: (id: string) => VideoMedia | undefined
  /** A new file of the account, from an upload, a link or the AI. */
  arrived: (file: VideoMedia) => void
  remove: (file: VideoMedia) => Promise<void>
  error: VideoErrorCode | null
  /** The uploads of every panel; each shows its own (`from`). */
  sending: readonly Sending[]
  /** Uploads these one after another; `done` gets each one once it can be played. */
  send: (files: readonly File[], options: { from: PanelId; recorded?: boolean; done?: (file: VideoMedia) => void }) => void
  dismiss: (key: number) => void
  /** The last upload was refused because the storage is full. */
  full: boolean
}

export function useLibrary(): Library {
  const t = useTranslations('video')
  const [lists, setLists] = useState<Record<Place, readonly VideoMedia[] | null>>({ mine: null, aset: null })
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [sending, setSending] = useState<readonly Sending[]>([])
  const [full, setFull] = useState(false)
  const asked = useRef(new Set<Place>())
  const count = useRef(0)
  const queue = useRef(Promise.resolve())
  const leave = useRef<AbortController>(undefined)
  useEffect(() => {
    const now = new AbortController()
    leave.current = now
    return () => now.abort()
  }, [])

  const load = useCallback((place: Place) => {
    if (asked.current.has(place)) return
    asked.current.add(place)
    videoApi<{ media: VideoMedia[] }>(place === 'aset' ? 'media?dari=aset' : 'media').then(({ media }) => {
      setError(null)
      // What arrived while the list was on its way stays in front.
      setLists((before) => ({ ...before, [place]: [...(before[place] ?? []).filter((one) => !media.some((other) => other.id === one.id)), ...media] }))
    }).catch((cause: unknown) => {
      asked.current.delete(place)
      setError(errorCode(cause))
    })
  }, [])

  const arrived = (file: VideoMedia) => setLists((before) => ({ ...before, mine: [file, ...(before.mine ?? []).filter((one) => one.id !== file.id)] }))
  const remove = async (file: VideoMedia) => {
    if (!await confirmDialog({ title: t('media.removeAsk', { name: file.title || t('media.unnamed') }), description: t('media.removeNote'), confirmLabel: t('media.remove'), tone: 'danger' })) return
    setError(null)
    try {
      await videoApi(`media/${file.id}`, { method: 'DELETE' })
      setFull(false)
      setLists((before) => ({ ...before, mine: before.mine && before.mine.filter((one) => one.id !== file.id) }))
    } catch (cause) {
      setError(errorCode(cause))
    }
  }

  const change = (key: number, next: Partial<Sending>) => setSending((before) => before.map((one) => one.key === key ? { ...one, ...next } : one))
  const dismiss = (key: number) => setSending((before) => before.filter((one) => one.key !== key))
  const send: Library['send'] = (files, { from, recorded, done }) => {
    const rows = files.map((file) => ({ file, key: ++count.current }))
    setSending((before) => [...before.filter((one) => !one.error || one.from !== from), ...rows.map(({ file, key }) => ({ key, from, name: file.name, share: 0, error: null }))])
    // One at a time: a phone's upload speed is shared anyway, and the worker prepares them one by one.
    for (const { file, key } of rows) {
      queue.current = queue.current.then(async () => {
        const signal = leave.current?.signal
        if (signal?.aborted) return
        try {
          const id = await uploadVideoFile(file, { recorded, signal, onProgress: (share) => change(key, { share }) })
          change(key, { share: 1 })
          const ready = await followMedia(id, signal)
          setFull(false)
          dismiss(key)
          if (!recorded) arrived(ready)
          done?.(ready)
        } catch (cause) {
          if (signal?.aborted) return
          const code = errorCode(cause)
          if (code === 'storage') { setFull(true); dismiss(key) } else change(key, { error: code })
        }
      })
    }
  }

  return { ...lists, load, find: (id) => lists.mine?.find((file) => file.id === id) ?? lists.aset?.find((file) => file.id === id), arrived, remove, error, sending, send, dismiss, full }
}
