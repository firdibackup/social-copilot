import 'server-only'
import { AiLimitError, TrialLimitError } from '../ai'
import { RouterApiError } from '../nine-router'
import { PostLockedError } from '../posts'
import { StorageFullError } from '../storage-quota'
import { VideoError } from './error'
import { BadMediaFile } from './ffmpeg'
import type { VideoErrorCode } from './options'
import { InvalidVideoDoc } from './validate'

/** What the owner reads about a failure; anything unexpected is 'server' and belongs in the log. */
export function videoErrorCode(error: unknown): VideoErrorCode {
  if (error instanceof VideoError) return error.code
  if (error instanceof InvalidVideoDoc) return 'invalid_doc'
  if (error instanceof BadMediaFile) return 'bad_file'
  if (error instanceof TrialLimitError) return 'trial'
  if (error instanceof AiLimitError) return 'quota'
  if (error instanceof StorageFullError) return 'storage'
  if (error instanceof PostLockedError) return 'post_locked'
  if (error instanceof RouterApiError) {
    if (error.status === 429) return 'busy'
    if (error.status === 0) return 'connection'
    if (error.status === 200 || error.status === 400) return 'refused'
  }
  return 'server'
}
