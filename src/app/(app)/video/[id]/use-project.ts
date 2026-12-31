'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { errorCode, videoApi } from '@/lib/video/client'
import { followMusic } from '@/lib/video/compose'
import type { VideoDoc } from '@/lib/video/doc'
import { redo, startHistory, step, undo, type History } from '@/lib/video/history'
import type { VideoErrorCode, VideoProjectDetail } from '@/lib/video/options'

const SAVE_AFTER_MS = 1000
const RETRY_AFTER_MS = 5000

export interface SaveState { state: 'saved' | 'dirty' | 'saving' | 'conflict' | 'error'; error: VideoErrorCode | null }
export type Edit = (change: (doc: VideoDoc) => VideoDoc, tag?: string | null) => void

/**
 * The document being edited: undo, redo and autosave. One save runs at a time and carries the revision it was made
 * from; when another tab saved meanwhile the server answers `conflict` and saving stops until the owner chooses.
 */
export function useProject(project: Pick<VideoProjectDetail, 'id' | 'doc' | 'revision'>, lengthOf: (assetId: string) => number | undefined) {
  const { id } = project
  const [history, setHistory] = useState(() => startHistory(project.doc))
  const [revision, setRevision] = useState(project.revision)
  const [save, setSave] = useState<SaveState>({ state: 'saved', error: null })
  const now = useRef<History<VideoDoc>>(history)
  const saved = useRef({ doc: project.doc, revision: project.revision })
  const running = useRef<Promise<boolean> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const stopped = useRef(false)
  const held = useRef(false)

  /** Saves until nothing is left to save. False when it didn't work out. */
  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current)
    if (stopped.current) return Promise.resolve(false)
    if (running.current) return running.current
    // Without an await the function below would end before `running` holds it, and nothing would ever be saved again.
    if (now.current.present === saved.current.doc) {
      setSave({ state: 'saved', error: null })
      return Promise.resolve(true)
    }
    running.current = (async () => {
      try {
        while (now.current.present !== saved.current.doc) {
          const doc = now.current.present
          setSave({ state: 'saving', error: null })
          const answer = await videoApi<{ revision: number }>(`projects/${id}`, { method: 'PUT', body: { revision: saved.current.revision, doc } })
          saved.current = { doc, revision: answer.revision }
          setRevision(answer.revision)
        }
        setSave({ state: 'saved', error: null })
        return true
      } catch (cause) {
        const error = errorCode(cause)
        if (error === 'conflict') {
          stopped.current = true
          setSave({ state: 'conflict', error })
        } else {
          setSave({ state: 'error', error })
          // A document the server refuses stays refused until it is changed.
          if (error !== 'invalid_doc' && error !== 'invalid_media' && error !== 'over_limit') timer.current = setTimeout(() => window.dispatchEvent(new Event(RETRY)), RETRY_AFTER_MS)
        }
        return false
      } finally {
        running.current = null
      }
    })()
    return running.current
  }, [id])

  const set = useCallback((next: History<VideoDoc>) => {
    // After a conflict the newer version is the one that counts; here it can only be looked at.
    if (next === now.current || stopped.current || held.current) return
    now.current = next
    setHistory(next)
    setSave((before) => before.state === 'saving' ? before : { state: 'dirty', error: null })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(), SAVE_AFTER_MS)
  }, [flush])

  /** While a file is being made nothing changes, so that file is what the editor shows. Saving goes on. */
  const hold = useCallback((on: boolean) => { held.current = on }, [])

  useEffect(() => {
    const again = () => void flush()
    const hidden = () => { if (document.hidden) void flush() }
    const leave = (event: BeforeUnloadEvent) => { if (now.current.present !== saved.current.doc) event.preventDefault() }
    window.addEventListener(RETRY, again)
    window.addEventListener('beforeunload', leave)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener(RETRY, again)
      window.removeEventListener('beforeunload', leave)
      document.removeEventListener('visibilitychange', hidden)
      // Leaving for another page of the app saves what the timer still held.
      void flush()
    }
  }, [flush])

  return useMemo(() => ({
    doc: history.present,
    /** The document this instant, for handlers that run after an await. */
    latest: () => now.current.present,
    revision, save, flush, hold,
    edit: ((change, tag = null) => {
      const { present, past } = now.current
      set(step(now.current, followMusic([present, ...past.slice(-1)], change(present), lengthOf), tag))
    }) as Edit,
    undo: () => set(undo(now.current)),
    redo: () => set(redo(now.current)),
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
  }), [history, revision, save, flush, hold, set, lengthOf])
}

const RETRY = 'video-save-again'
