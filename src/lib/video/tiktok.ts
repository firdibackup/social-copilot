import 'server-only'
import { createWriteStream } from 'node:fs'
import { rm } from 'node:fs/promises'
import { request, type IncomingMessage } from 'node:http'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { describeError } from '../errors'
import { allowsId } from './access'
import { VideoError } from './error'
import type { MediaHit } from './options'

/**
 * TikTok films for a reel, asked from our own searcher (`scripts/tiktok-vps/`), which runs apart from the app behind a
 * Unix socket. Only for the reels of admins and test accounts (owner's decision, 29 Dec 2026): these films aren't free
 * to use, so they are never offered in the editor's own search and never made for a customer.
 */

/** A picture a reel may use. TikTok stands only here: `MediaHit` is what a browser may ask for. */
export type ReelHit = Omit<MediaHit, 'provider'> & { provider: MediaHit['provider'] | 'tiktok' }

/** What a topic page shows of a film: enough to see how fast it is liked. TikTok gives no number of views there. */
export type TikTokHit = ReelHit & { likes: number | null; comments: number | null }

export interface TikTok {
  /** The films of one topic, or none: a searcher that is busy, down or refused never stops a reel. */
  search(topic: string, until: number): Promise<ReelHit[]>
  /** Saves one of them; an error that isn't worth another try when TikTok refuses. */
  save(hit: ReelHit, path: string): Promise<void>
  /** A picture of it that is here already, so its thumbnail's address, which ends by itself, isn't needed. */
  cover?(hit: ReelHit): Buffer | null
}

const ANSWER_BYTES = 512 * 1024
const FILM_BYTES = 40 * 1024 * 1024
const SEARCH_MS = 90_000
const FILM_MS = 75_000
const VIDEOS = 20
/** So many films in a row that TikTok won't hand out, and this reel stops asking. */
const REFUSALS = 2

const countOf = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 2_147_483_647 ? value : null)

/** What the searcher says is checked again: it reads a stranger's page, and its words end up in addresses and on screen. */
function hitsOf(answer: unknown): TikTokHit[] {
  const { videos } = (answer ?? {}) as { videos?: unknown }
  return (Array.isArray(videos) ? videos.slice(0, VIDEOS) : []).flatMap((one: Record<string, unknown> | null): TikTokHit[] => {
    const { id, user, caption, thumb, likes, comments } = one ?? {}
    if (typeof id !== 'string' || !/^\d{15,20}$/.test(id) || typeof user !== 'string' || !/^[\w.-]{1,40}$/.test(user)) return []
    if (typeof thumb !== 'string' || !/^https:\/\/[a-z0-9-]+\.tiktokcdn(?:-us|-eu)?\.com\/[^\s"'<>\\]{1,2000}$/.test(thumb)) return []
    const title = (typeof caption === 'string' ? caption : '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 300)
    const pageUrl = `https://www.tiktok.com/@${user}/video/${id}`
    return [{ key: `tiktok:${id}`, provider: 'tiktok', kind: 'video', title: title || `Video @${user}`, thumbUrl: thumb, fileUrl: pageUrl, pageUrl, author: `@${user}`, license: 'TikTok', width: 0, height: 0, durationMs: 0, likes: countOf(likes), comments: countOf(comments) }]
  })
}

function ask(socketPath: string, path: string, signal: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    request({ socketPath, path, signal, headers: { host: 'tiktok' } }, resolve).on('error', reject).end()
  })
}

async function jsonOf(answer: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of answer as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > ANSWER_BYTES) throw new Error('jawaban pencari TikTok terlalu besar')
    chunks.push(chunk)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}

const socketPath = () => process.env.TIKTOK_SEARCH_SOCKET?.trim()

/** One topic's page. `refused`: TikTok turned the searcher away, so whoever asks stops asking. */
export async function searchTikTok(topic: string, signal: AbortSignal): Promise<{ refused: boolean; hits: TikTokHit[] }> {
  const socket = socketPath()
  if (!socket) return { refused: false, hits: [] }
  const answer = await ask(socket, `/cari?q=${encodeURIComponent(topic.slice(0, 100))}`, AbortSignal.any([signal, AbortSignal.timeout(SEARCH_MS)]))
  const found = await jsonOf(answer) as { status?: unknown }
  if (found?.status === 'ditolak') return { refused: true, hits: [] }
  if (answer.statusCode !== 200) throw new Error(`HTTP ${answer.statusCode}`)
  return { refused: false, hits: hitsOf(found) }
}

/** The searcher for this user's reel, or null when it isn't set up or the user may not have it. */
export async function openTikTok(userId: string, signal: AbortSignal): Promise<TikTok | null> {
  if (!socketPath()) return null
  // Never wider than admins and test accounts, whatever the switches for Reels say.
  const allowed = await allowsId('test', userId).catch((error: unknown) => {
    console.error('[video] izin video TikTok tidak bisa diperiksa, dilewati:', describeError(error))
    return false
  })
  return allowed ? tikTokSession(signal) : null
}

/** One round of asking the searcher, for whoever may already have it: it stops by itself once TikTok refuses. */
export function tikTokSession(signal: AbortSignal): TikTok {
  const socket = socketPath()
  let refused = false
  let refusals = 0
  const answers = new Map<string, ReelHit[]>()
  return {
    async search(topic, until) {
      const known = answers.get(topic.toLowerCase())
      const leftMs = until - Date.now()
      if (known || refused || leftMs <= 0) return known ?? []
      try {
        const { refused: turnedAway, hits } = await searchTikTok(topic, AbortSignal.any([signal, AbortSignal.timeout(Math.max(1, leftMs))]))
        if (turnedAway) {
          refused = true
          console.warn('[video] pencari TikTok ditolak TikTok: memakai foto dan video lain')
          return []
        }
        answers.set(topic.toLowerCase(), hits)
        return hits
      } catch (error) {
        signal.throwIfAborted()
        console.error('[video] pencari TikTok tidak menjawab:', describeError(error))
        return []
      }
    },
    async save(hit, path) {
      if (!socket || refused || refusals >= REFUSALS) throw new VideoError('source_failed', 'HTTP 403')
      const [, user, id] = hit.pageUrl.match(/@([\w.-]{1,40})\/video\/(\d{15,20})$/) ?? []
      const limit = AbortSignal.any([signal, AbortSignal.timeout(FILM_MS)])
      try {
        const answer = await ask(socket, `/ambil?user=${user}&id=${id}`, limit)
        if (answer.statusCode === 403) refusals++
        if (answer.statusCode !== 200) {
          answer.destroy()
          throw new VideoError('source_failed', `HTTP ${answer.statusCode}`)
        }
        refusals = 0
        let size = 0
        const counted = new Transform({
          transform(chunk: Buffer, _encoding, next) {
            size += chunk.length
            next(size > FILM_BYTES ? new VideoError('too_big') : null, chunk)
          },
        })
        await pipeline(answer, counted, createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal: limit })
      } catch (error) {
        await rm(path, { force: true })
        signal.throwIfAborted()
        throw error instanceof VideoError ? error : new VideoError('source_failed', describeError(error))
      }
    },
  }
}
