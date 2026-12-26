'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorCode, followJob, videoApi } from '@/lib/video/client'
import type { VideoErrorCode, VideoJob, VideoProjectDetail, VideoRender } from '@/lib/video/options'

export interface RenderState {
  /** The newest finished file, also when the video has changed since (compare its `revision`). */
  file: VideoRender | null
  /** The job that makes the next one, while it waits or runs. */
  job: VideoJob | null
  starting: boolean
  error: VideoErrorCode | null
  /** Saves what is open, then has the file made. The cover is the picture at `coverAtMs`. */
  make: (coverAtMs: number) => Promise<void>
  cancel: () => Promise<void>
}

/** Lives in the editor, not in the dialog, so closing the dialog doesn't lose sight of the file being made. */
export function useRender(project: VideoProjectDetail, flush: () => Promise<boolean>): RenderState {
  const [file, setFile] = useState(project.render)
  const [job, setJob] = useState<VideoJob | null>(project.jobs.find((one) => one.kind === 'render' && (one.status === 'pending' || one.status === 'running')) ?? null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<VideoErrorCode | null>(null)
  const jobId = job?.id ?? null

  useEffect(() => {
    if (!jobId) return
    const leave = new AbortController()
    followJob(jobId, setJob, leave.signal)
      .then(() => videoApi<{ project: VideoProjectDetail }>(`projects/${project.id}`, { signal: leave.signal }))
      .then((answer) => { setFile(answer.project.render); setJob(null) })
      .catch((cause: unknown) => { if (!leave.signal.aborted) { setError(errorCode(cause)); setJob(null) } })
    return () => leave.abort()
  }, [jobId, project.id])

  const make = useCallback(async (coverAtMs: number) => {
    setStarting(true)
    setError(null)
    try {
      if (!await flush()) return setError('conflict')
      const answer = await videoApi<{ jobId: string }>(`projects/${project.id}/render`, { method: 'POST', body: { coverAtMs: Math.round(coverAtMs) } })
      setJob({ id: answer.jobId, kind: 'render', status: 'pending', step: '', progress: 0, error: null, projectId: project.id, assetId: null, result: null, createdAt: '' })
    } catch (cause) {
      setError(errorCode(cause))
    } finally {
      setStarting(false)
    }
  }, [flush, project.id])
  const cancel = useCallback(async () => {
    if (jobId) await videoApi(`jobs/${jobId}`, { method: 'DELETE' }).catch((cause: unknown) => setError(errorCode(cause)))
  }, [jobId])
  return useMemo(() => ({ file, job, starting, error, make, cancel }), [file, job, starting, error, make, cancel])
}
