'use client'

import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { errorCode, fileFault, followMedia, uploadVideoFile, videoApi } from '@/lib/video/client'
import { uploadKind, type AssetKind, type VideoErrorCode, type VideoMedia } from '@/lib/video/options'
import { confirmDialog } from './confirm-dialog'

/** `from`: the panel or tab that started it. */
export interface Sending { key: number; from: string; file: File; kind: AssetKind | null; name: string; share: number; error: VideoErrorCode | null }

/** The owner's files: what is in them, what is being uploaded, and whether there is room for more. */
export interface Library {
  /** Newest first; null until `load` has answered. */
  files: readonly VideoMedia[] | null
  /** Asks once; a failed one may be asked again. */
  load: () => void
  find: (id: string) => VideoMedia | undefined
  /** A new file of the account, from an upload, a link or the AI. */
  arrived: (file: VideoMedia) => void
  /** Asks first; true when all of them are gone. What a video still uses stays. */
  remove: (files: readonly VideoMedia[]) => Promise<boolean>
  error: VideoErrorCode | null
  /** The uploads of every panel; each shows its own (`from`). */
  sending: readonly Sending[]
  /** Uploads these one after another; `done` gets each one once it can be played. */
  send: (files: readonly File[], options: { from: string; recorded?: boolean; done?: (file: VideoMedia) => void }) => void
  dismiss: (key: number) => void
  /** The last upload was refused because the storage is full. */
  full: boolean
}

/** `initial`: files the page already has, so nothing has to be loaded. Its uploads go on when the owner looks at another page meanwhile; the editor's stop, because they belong to what is open. */
export function useVideoLibrary(initial?: readonly VideoMedia[]): Library {
  const t = useTranslations('video')
  const [list, setList] = useState<readonly VideoMedia[] | null>(initial ?? null)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const [sending, setSending] = useState<readonly Sending[]>([])
  const [full, setFull] = useState(false)
  const asked = useRef(initial !== undefined)
  const count = useRef(0)
  const queue = useRef(Promise.resolve())
  const leave = useRef<AbortController>(undefined)
  const goesOn = initial !== undefined
  useEffect(() => {
    const now = new AbortController()
    leave.current = now
    return () => { if (!goesOn) now.abort() }
  }, [goesOn])

  // Still being prepared when the list was read, by a page that was left meanwhile.
  const watched = useRef(new Set<string>())
  useEffect(() => {
    const signal = leave.current?.signal
    const put = (file: VideoMedia) => setList((before) => before && before.map((one) => one.id === file.id ? file : one))
    for (const file of list ?? []) {
      if (file.status !== 'processing' || watched.current.has(file.id)) continue
      watched.current.add(file.id)
      followMedia(file.id, signal).then(put, (cause: unknown) => { if (!signal?.aborted) put({ ...file, status: 'failed', error: errorCode(cause) }) })
    }
  }, [list])

  const load = useCallback(() => {
    if (asked.current) return
    asked.current = true
    videoApi<{ media: VideoMedia[] }>('media').then(({ media }) => {
      setError(null)
      // What arrived while the list was on its way stays in front.
      setList((before) => [...(before ?? []).filter((one) => !media.some((other) => other.id === one.id)), ...media])
    }).catch((cause: unknown) => {
      asked.current = false
      setError(errorCode(cause))
    })
  }, [])

  const arrived = (file: VideoMedia) => setList((before) => [file, ...(before ?? []).filter((one) => one.id !== file.id)])
  const remove: Library['remove'] = async (files) => {
    const [first] = files
    setError(null)
    if (!first || !await confirmDialog({
      title: files.length === 1 ? t('media.removeAsk', { name: first.title || t('media.unnamed') }) : t('media.removeMany', { count: files.length }),
      description: t('media.removeNote', { count: files.length }), confirmLabel: t('media.remove'), tone: 'danger',
    })) return false
    let whole = true
    for (const file of files) {
      try {
        await videoApi(`media/${file.id}`, { method: 'DELETE' })
        setFull(false)
        setList((before) => before && before.filter((one) => one.id !== file.id))
      } catch (cause) {
        whole = false
        setError(errorCode(cause))
        // Another file may still go; anything else than that will happen again.
        if (errorCode(cause) !== 'in_use') break
      }
    }
    return whole
  }

  const change = (key: number, next: Partial<Sending>) => setSending((before) => before.map((one) => one.key === key ? { ...one, ...next } : one))
  const dismiss = (key: number) => setSending((before) => before.filter((one) => one.key !== key))
  const send: Library['send'] = (files, { from, recorded, done }) => {
    // A file that can't go says so at once, not after the ones before it.
    const rows = files.map((file) => ({ file, key: ++count.current, error: fileFault(file) }))
    setSending((before) => [...before.filter((one) => !one.error || one.from !== from), ...rows.map(({ file, key, error }) => ({ key, from, file, kind: uploadKind(file.name, file.type), name: file.name, share: 0, error }))])
    // One at a time: a phone's upload speed is shared anyway, and the worker prepares them one by one.
    for (const { file, key, error } of rows) {
      if (error) continue
      queue.current = queue.current.then(async () => {
        const signal = leave.current?.signal
        if (signal?.aborted) return dismiss(key)
        try {
          const id = await uploadVideoFile(file, { recorded, signal, onProgress: (share) => change(key, { share }) })
          change(key, { share: 1 })
          const ready = await followMedia(id, signal)
          setFull(false)
          dismiss(key)
          if (!recorded) arrived(ready)
          done?.(ready)
        } catch (cause) {
          // The page is kept while another one is open, and would still show it on its way.
          if (signal?.aborted) return dismiss(key)
          const code = errorCode(cause)
          if (code === 'storage') { setFull(true); dismiss(key) } else change(key, { error: code })
        }
      })
    }
  }

  return { files: list, load, find: (id) => list?.find((file) => file.id === id), arrived, remove, error, sending, send, dismiss, full }
}
