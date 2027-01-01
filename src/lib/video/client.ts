import { isVideoError, UPLOAD_LIMITS, uploadKind, type VideoErrorCode, type VideoJob, type VideoMedia } from './options'

/** The browser's side of /api/video. Every failure is a VideoRequestError with a code of video.json `errors`. */

export class VideoRequestError extends Error {
  override name = 'VideoRequestError'
  constructor(readonly code: VideoErrorCode) { super(code) }
}
export const errorCode = (error: unknown): VideoErrorCode => error instanceof VideoRequestError ? error.code : 'server'

export async function videoApi<T = { ok: true }>(path: string, options: { method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal; keepalive?: boolean } = {}): Promise<T> {
  const { method, body, signal, keepalive } = options
  let response: Response
  try {
    response = await fetch(`/api/video/${path}`, { method, signal, keepalive, ...(body instanceof FormData ? { body } : body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new VideoRequestError('connection')
  }
  // A page instead of JSON is the login or a proxy's error.
  const answer = await response.json().catch(() => null) as { error?: unknown } | null
  if (response.ok && answer) return answer as T
  throw new VideoRequestError(isVideoError(answer?.error) ? answer.error : 'server')
}

/** A Storage link for a plain picture. The canvas asks for the same files with CORS, and Storage sends no `Vary: Origin`,
 * so a copy the browser cached for an <img> or a background would then be refused there; its own address keeps them apart. */
export const plainUrl = (signedUrl: string) => `${signedUrl}&tampil=1`

const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((done, stop) => {
  const timer = setTimeout(done, ms)
  signal?.addEventListener('abort', () => { clearTimeout(timer); stop(signal.reason) }, { once: true })
})

/** Asks until `read` gives an answer; a lost connection is waited out for about half a minute. */
async function follow<T>(read: () => Promise<T | null>, signal?: AbortSignal): Promise<T> {
  for (let lost = 0; ;) {
    signal?.throwIfAborted()
    try {
      const value = await read()
      if (value !== null) return value
      lost = 0
    } catch (error) {
      if (errorCode(error) !== 'connection' || ++lost > 15) throw error
    }
    await wait(2000, signal)
  }
}

/** Follows a job to its end; a failed one throws its reason. */
export const followJob = (id: string, onProgress?: (job: VideoJob) => void, signal?: AbortSignal): Promise<VideoJob> => follow(async () => {
  const { job } = await videoApi<{ job: VideoJob }>(`jobs/${id}`, { signal })
  onProgress?.(job)
  if (job.status === 'failed' || job.status === 'cancelled') throw new VideoRequestError(job.error ?? (job.status === 'cancelled' ? 'cancelled' : 'server'))
  return job.status === 'ready' ? job : null
}, signal)

/** Waits until a file has been prepared. */
export const followMedia = (id: string, signal?: AbortSignal): Promise<VideoMedia> => follow(async () => {
  const { media: [file] } = await videoApi<{ media: VideoMedia[] }>(`media?ids=${id}`, { signal })
  if (!file) throw new VideoRequestError('asset_missing')
  if (file.status === 'failed') throw new VideoRequestError(file.error ?? 'server')
  return file.status === 'ready' ? file : null
}, signal)

/** What is wrong with a file before anything of it is sent. */
export function fileFault(file: File): VideoErrorCode | null {
  const kind = uploadKind(file.name, file.type)
  if (!kind || !file.size) return 'bad_file'
  return file.size > UPLOAD_LIMITS[kind].bytes ? 'too_big' : null
}

/** Sends a file straight to Storage. `onProgress` gets 0..1; fetch can't tell that, so this is an XHR. */
export async function uploadVideoFile(file: File, options: { recorded?: boolean; onProgress?: (share: number) => void; signal?: AbortSignal } = {}): Promise<string> {
  const fault = fileFault(file)
  if (fault) throw new VideoRequestError(fault)
  const { id, uploadUrl } = await videoApi<{ id: string; uploadUrl: string }>('media', { method: 'POST', body: { name: file.name, type: file.type, bytes: file.size, recorded: options.recorded === true }, signal: options.signal })
  try {
    await new Promise<void>((done, stop) => {
      const request = new XMLHttpRequest()
      request.open('PUT', uploadUrl)
      request.setRequestHeader('content-type', /^(video|audio|image)\//.test(file.type) ? file.type : 'application/octet-stream')
      request.upload.onprogress = (event) => { if (event.lengthComputable) options.onProgress?.(event.loaded / event.total) }
      request.onload = () => request.status < 300 ? done() : stop(new VideoRequestError(request.status === 413 ? 'too_big' : 'server'))
      request.onerror = () => stop(new VideoRequestError('connection'))
      request.onabort = () => stop(options.signal?.reason ?? new VideoRequestError('cancelled'))
      options.signal?.addEventListener('abort', () => request.abort(), { once: true })
      request.send(file)
    })
    await videoApi(`media/${id}`, { method: 'POST' })
    return id
  } catch (error) {
    void videoApi(`media/${id}`, { method: 'DELETE' }).catch(() => undefined)
    throw error
  }
}
