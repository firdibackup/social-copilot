'use client'

import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'
import { errorCode, followJob, followMedia, videoApi } from '@/lib/video/client'
import { withCutout, withoutCutout } from '@/lib/video/compose'
import type { Clip, Overlay, VideoDoc } from '@/lib/video/doc'
import { CUTOUT_MAX_MS, type VideoMedia } from '@/lib/video/options'
import type { Editor } from './editor-context'

/** A little more of a film than is shown, for the transitions beside it. */
const ROOM_MS = 500

export interface Cutouts {
  /** How far each is, 0 to 100, by the id of its clip or layer. */
  busy: Readonly<Record<string, number>>
  /** Takes the background away from what this clip or layer shows. */
  start: (item: Clip | Overlay, file: VideoMedia) => Promise<void>
  /** `cut` is the file without its background that it shows now. */
  restore: (id: string, cut: VideoMedia) => Promise<void>
}

/** Lives in the editor: the owner works on, and selects other things, while a background is taken away. */
export function useCutouts({ latest, edit, addFiles, locked, say }: Pick<Editor, 'latest' | 'edit' | 'addFiles' | 'locked' | 'say'>): Cutouts {
  const t = useTranslations('video')
  const [busy, setBusy] = useState<Cutouts['busy']>({})
  const leave = useRef<AbortController>(null)
  useEffect(() => {
    const now = leave.current = new AbortController()
    return () => now.abort()
  }, [])
  // Nothing may change while the video is being made; what is done by then waits for that.
  const closed = useRef<{ open: Promise<void> }>(null)
  useEffect(() => {
    if (!locked) return
    let tell = () => {}
    closed.current = { open: new Promise<void>((done) => { tell = done }) }
    return () => { closed.current = null; tell() }
  }, [locked])

  const report = useCallback((id: string, percent: number | null) => setBusy((now) => {
    const rest = Object.fromEntries(Object.entries(now).filter(([one]) => one !== id))
    return percent === null ? rest : { ...rest, [id]: percent }
  }), [])
  const run = async (id: string, work: (signal: AbortSignal) => Promise<{ change: (doc: VideoDoc) => VideoDoc; text: string }>) => {
    const { signal } = leave.current!
    report(id, 0)
    try {
      const { change, text } = await work(signal)
      while (closed.current) await closed.current.open
      if (signal.aborted) return
      const changed = change(latest()) !== latest()
      if (changed) edit(change)
      say(changed ? text : t('kanvas.cutout.gone'), changed ? 'info' : 'bad')
    } catch (error) {
      if (!signal.aborted) say(t(`errors.${errorCode(error)}`), 'bad')
    } finally {
      report(id, null)
    }
  }

  return {
    busy,
    start: async (item, file) => {
      const { media } = item
      const part = media.kind === 'video' ? { startMs: media.trimStartMs, endMs: Math.min(file.durationMs, media.trimStartMs + item.durationMs * media.speed) } : null
      if (part && part.endMs - part.startMs > CUTOUT_MAX_MS) return say(t('errors.cutout_long'), 'bad')
      const body = { assetId: file.id, ...(part && { startMs: Math.max(0, part.startMs - ROOM_MS), endMs: Math.min(file.durationMs, part.endMs + ROOM_MS) }) }
      await run(item.id, async (signal) => {
        const made = await videoApi<{ id: string; jobId: string }>('cutout', { method: 'POST', body, signal })
        await followJob(made.jobId, (job) => report(item.id, job.progress), signal)
        const cut = await followMedia(made.id, signal)
        addFiles([cut])
        return { change: (doc) => withCutout(doc, item.id, cut), text: t('kanvas.cutout.done') }
      })
    },
    restore: (id, cut) => run(id, async (signal) => {
      addFiles([await followMedia(cut.cut!.from, signal)])
      return { change: (doc) => withoutCutout(doc, id, cut), text: t('kanvas.cutout.restored') }
    }),
  }
}
