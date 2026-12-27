import 'server-only'
import { join } from 'node:path'
import { downloadPublic, RemoteFetchError } from '../web-fetch'
import { VideoError } from './error'
import { fileUserAgent, providerFile } from './media-search'
import { UPLOAD_LIMITS, type MediaHit } from './options'
import { videoLabels } from './reel-labels'

/** Commons authors sometimes carry a label of their own ("Foto: Jonn Leffmann"). */
const AUTHOR_LABEL = /^(?:foto|photo|video|image|picture)(?:graph)?(?: by| oleh)?\s*:\s*/i
/** Commons writes a missing author twice, once for screen readers. */
const UNKNOWN_TWICE = /^(unknown author)\s+\1$/i
/** The credit line of a free photo or video, as the document stores it. */
export const hitCredit = (hit: Pick<MediaHit, 'kind' | 'author' | 'license'>, language: string) =>
  `${videoLabels(language)[hit.kind === 'video' ? 'video' : 'photo']}: ${hit.author.replace(AUTHOR_LABEL, '').replace(UNKNOWN_TWICE, '$1').slice(0, 80)} / ${hit.license.slice(0, 80)}`

/** Saves a search result's file in `dir`. Only the provider's own hosts are asked, at every redirect. */
export async function fetchHit(hit: Pick<MediaHit, 'provider' | 'kind' | 'fileUrl'>, dir: string, signal: AbortSignal, name = 'hit', maxBytes = UPLOAD_LIMITS[hit.kind].bytes): Promise<string> {
  const url = providerFile(hit.provider, hit.fileUrl)
  if (!url) throw new VideoError('bad_link')
  const path = join(/*turbopackIgnore: true*/ dir, name)
  try {
    await downloadPublic(url.href, path, maxBytes, signal, { allowedHostname: url.hostname, userAgent: fileUserAgent(hit.provider) })
  } catch (error) {
    signal.throwIfAborted()
    throw error instanceof RemoteFetchError ? new VideoError(/batas/.test(error.message) ? 'too_big' : 'source_failed', error.message) : error
  }
  return path
}
