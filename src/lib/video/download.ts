import 'server-only'
import { readdir, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Locale } from '@/i18n/locale-config'
import { CommonsBusy, commonsTitle, findCommonsFile, isCommonsHost } from '../commons'
import { downloadPublic, RemoteFetchError } from '../web-fetch'
import { VideoError } from './error'
import { fetchHit, hitCredit } from './fetch-hit'
import { ffmpegPath, ffprobePath, run } from './ffmpeg'
import { UPLOAD_LIMITS, type AssetKind } from './options'
import { sourceLabel } from './reel-labels'

/**
 * The one door for a link the owner pasted. A page of a known video site goes through yt-dlp, a separate program that
 * is run only for those sites; a Wikimedia Commons address goes through its API, as in Cari; anything else has to be a
 * file itself. A site that asks who we are, or refuses, is left
 * alone: no cookies, no proxy and no tokens to get around it. The owner is told to upload the file instead.
 */
export interface LinkFile {
  path: string
  kind: AssetKind
  title: string
  license: string
  credit: string
  pageUrl: string
  /** What still has to be left out at the start; 0 when only the piece was fetched. */
  startMs: number
}

const SITES = [
  'youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'facebook.com', 'fb.watch', 'twitter.com', 'x.com', 'vimeo.com', 'dailymotion.com', 'dai.ly',
  'threads.net', 'threads.com', 'pinterest.com', 'pin.it', 'reddit.com', 'twitch.tv', 'streamable.com',
]
export const isVideoSite = (hostname: string) => {
  const host = hostname.toLowerCase()
  return SITES.some((site) => host === site || host.endsWith(`.${site}`))
}

/** A short piece, not a copy of someone's whole video. */
export const LINK_CLIP_MS = 60_000
/** A link to a longer video is refused, however short the piece asked for (owner, 31 Dec 2026). A "5 minute" file is often a fraction over. */
export const LINK_MAX_MS = 301_000

// FFmpeg ends with code 8 on an HTTP error: YouTube sometimes names the video and then refuses the film itself.
const REFUSED = /ffmpeg exited with code 8\b|confirm you.re not a bot|sign in|log ?in|cookies|private|HTTP Error 40[13]|HTTP Error 429|too many requests|not available in your|rate.?limit|blocked|age.?restrict|members.only/i
const UNSUPPORTED = /unsupported url|no suitable extractor|no video|not a video|does not pass filter|requested format is not available/i

const text = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''

const readFacts = (line: string | undefined): Record<string, unknown> => {
  try { return JSON.parse(line ?? '{}') as Record<string, unknown> } catch { return {} }
}

// A program that reads the web gets none of the app's keys.
const bareEnv = (dir: string) => ({ PATH: process.env.PATH, HOME: dir, LANG: 'C.UTF-8', PYTHONIOENCODING: 'utf-8' }) as unknown as NodeJS.ProcessEnv

/** How long the video behind a site's own file address is, read from its first bytes; 0 when it doesn't say. The address is signed: never logged. */
async function lengthAt(address: unknown, dir: string, signal: AbortSignal): Promise<number> {
  if (typeof address !== 'string' || !address.startsWith('https://')) return 0
  const answer = await run(ffprobePath(), ['-v', 'error', '-protocol_whitelist', 'https,tls,tcp,crypto', '-show_entries', 'format=duration', '-of', 'csv=p=0', address], { signal, timeoutMs: 20_000, env: bareEnv(dir) }).catch(() => {
    signal.throwIfAborted()
    return ''
  })
  return (Number(answer.toString().trim()) || 0) * 1000
}

async function fromSite(url: URL, dir: string, startMs: number, locale: Locale, signal: AbortSignal): Promise<LinkFile> {
  const start = Math.max(0, Math.round(startMs / 1000))
  const answer = await run(process.env.YTDLP_PATH?.trim() || 'yt-dlp', [
    '--ignore-config', '--no-plugin-dirs', '--no-playlist', '--no-cache-dir', '--no-cookies', '--use-extractors', 'all,-generic', '--no-warnings', '--no-progress',
    '--socket-timeout', '20', '--retries', '2', '--match-filters', `!is_live & duration<=?${LINK_MAX_MS / 1000}`, '--max-filesize', String(UPLOAD_LIMITS.video.bytes),
    '--format-sort', 'res:1080,vcodec:h264', '--download-sections', `*${start}-${start + LINK_CLIP_MS / 1000}`, ...(isAbsolute(ffmpegPath()) ? ['--ffmpeg-location', ffmpegPath()] : []),
    '--paths', dir, '--output', 'link.%(ext)s', '--no-simulate',
    // The first line comes before the filter, so a video that is turned down still says how long it is.
    '--print', 'pre_process:%(.{duration})j', '--print', '%(.{title,uploader,license,webpage_url,url,requested_formats})j', '--', url.toString(),
  ], {
    signal, timeoutMs: 5 * 60_000, env: bareEnv(dir),
  }).catch((error: unknown) => {
    signal.throwIfAborted()
    const said = error instanceof Error ? error.message : ''
    if (UNSUPPORTED.test(said)) throw new VideoError('link_unsupported')
    throw new VideoError(REFUSED.test(said) ? 'source_blocked' : 'source_failed', said.match(/ERROR: [^\n]{0,160}/)?.[0]?.replace(/https?:\S+/g, '<url>') ?? '')
  })
  const lines = answer.toString().trim().split('\n')
  const seconds = Number(readFacts(lines[0]).duration) || 0
  if (seconds * 1000 > LINK_MAX_MS) throw new VideoError('link_long')
  const name = (await readdir(dir)).find((file) => file.startsWith('link.') && !/\.(part|ytdl)$/.test(file))
  // A filtered video (a live stream, a file too big) ends without an error and without a file.
  if (!name) throw new VideoError('link_unsupported')
  const path = join(dir, name)
  if ((await stat(path)).size > UPLOAD_LIMITS.video.bytes) throw new VideoError('too_big')
  const facts = readFacts(lines.at(-1))
  // Instagram doesn't say how long a video is.
  const formats = facts.requested_formats as { url?: unknown }[] | undefined
  if (!seconds && await lengthAt(formats?.[0]?.url ?? facts.url, dir, signal) > LINK_MAX_MS) throw new VideoError('link_long')
  return {
    path, kind: 'video', title: text(facts.title, 200), license: text(facts.license, 200), pageUrl: text(facts.webpage_url, 2000) || url.toString(), startMs: 0,
    credit: sourceLabel(text(facts.uploader, 80) || url.hostname.replace(/^www\./, ''), locale),
  }
}

/** The link's address when it can be asked for at all. */
export function parseLink(value: string): URL {
  const input = value.trim()
  const address = /^[a-z][a-z0-9+.-]*:/i.test(input) ? input : `https://${input}`
  if (input.length > 2000 || !URL.canParse(address)) throw new VideoError('bad_link')
  const url = new URL(address)
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || !url.hostname.includes('.')) throw new VideoError('bad_link')
  return url
}

/** Wikimedia turns down a plain download, but its API says where the file is, who made it and what may be done with it. */
async function fromCommons(url: URL, dir: string, startMs: number, locale: Locale, signal: AbortSignal): Promise<LinkFile> {
  const title = commonsTitle(url)
  if (!title) throw new VideoError('link_unsupported')
  const file = await findCommonsFile(title, UPLOAD_LIMITS.video.bytes, signal).catch((error: unknown) => {
    throw error instanceof CommonsBusy ? new VideoError('source_failed', 'Commons sibuk') : error
  })
  if (!file) throw new VideoError('link_unsupported')
  if (file === 'limited' || file === 'sharealike') throw new VideoError(file === 'limited' ? 'license_limits' : 'license_sharealike')
  const path = await fetchHit({ provider: 'commons', kind: file.kind, fileUrl: file.fileUrl }, dir, signal, 'link')
  return { path, kind: file.kind, title: file.title.slice(0, 200), license: file.license, credit: hitCredit(file, locale), pageUrl: file.pageUrl, startMs }
}

/** `locale`: the language the credit is written in. */
export async function downloadLink(value: string, dir: string, startMs: number, locale: Locale, signal: AbortSignal): Promise<LinkFile> {
  const url = parseLink(value)
  if (isVideoSite(url.hostname)) return fromSite(url, dir, startMs, locale, signal)
  if (isCommonsHost(url.hostname)) return fromCommons(url, dir, startMs, locale, signal)
  const path = join(dir, 'link')
  const { contentType } = await downloadPublic(url.toString(), path, UPLOAD_LIMITS.video.bytes, signal).catch((error: unknown) => {
    signal.throwIfAborted()
    if (!(error instanceof RemoteFetchError)) throw error
    throw new VideoError(/HTTP 40[13]|HTTP 429/.test(error.message) ? 'source_blocked' : /batas/.test(error.message) ? 'too_big' : 'source_failed', error.message)
  })
  // A page, not a file.
  if (/^text\/|html|json|xml/i.test(contentType)) throw new VideoError('link_unsupported')
  const name = decodeURIComponent(url.pathname.split('/').at(-1) ?? '').replace(/\.[a-z0-9]{2,4}$/i, '')
  return { path, kind: 'video', title: name.slice(0, 200), license: '', credit: sourceLabel(url.hostname.replace(/^www\./, ''), locale), pageUrl: url.toString(), startMs }
}
