import { GenerationCancelled } from '../generation-cancellation'
import type { VideoErrorCode } from './options'

/** Something the owner can read about, by its key in messages/<bahasa>/video.json `errors`. */
export class VideoError extends Error {
  override name = 'VideoError'
  constructor(readonly code: VideoErrorCode, detail = '') { super(detail ? `Video: ${code} (${detail})` : `Video: ${code}`) }
}

const REFUSALS: Record<string, VideoErrorCode> = {
  project_not_found: 'project_missing', asset_not_found: 'asset_missing', job_not_found: 'project_missing', invalid_media: 'invalid_media',
  reel_in_progress: 'reel_running', daily_limit: 'daily_limit', too_many_projects: 'too_many_projects', too_many_components: 'too_many_components',
  not_rendered: 'not_rendered', already_published: 'already_published', post_locked: 'post_locked', post_publishing: 'post_publishing',
}

/** The answer of a video SQL function, its `raise exception` codes turned into errors of the editor. */
export function answered<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (!error) return data
  if (error.message === 'generation_cancelled') throw new GenerationCancelled()
  const code = REFUSALS[error.message]
  throw code ? new VideoError(code) : new Error(`Supabase: ${error.message}`)
}
