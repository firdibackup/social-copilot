import type { PostStatus } from '../post-status'
import type { TikTokOptions } from '../tiktok-options'
import type { CoverWords } from './cover-design'
import type { ChromaKey, Component, Motion, Transition, VideoDoc } from './doc'
import type { ReelDraft } from './reel-text'

/** What the browser and the server share about projects, files and jobs. No server code here. */

export type JobKind = 'script' | 'reel' | 'render' | 'media' | 'import' | 'voice' | 'image' | 'subtitle' | 'cutout'
export type JobStatus = 'pending' | 'running' | 'ready' | 'failed' | 'cancelled'
export type AssetKind = 'video' | 'audio' | 'image'

/** Why something didn't work, as a key of messages/<bahasa>/video.json `errors`. */
export const VIDEO_ERRORS = [
  'server', 'busy', 'connection', 'refused', 'quota', 'trial', 'storage', 'stopped', 'cancelled',
  'project_missing', 'project_broken', 'asset_missing', 'daily_limit', 'too_many_projects', 'too_many_components', 'component_missing', 'reel_running', 'reel_exists', 'invalid_media', 'invalid_doc', 'empty_doc', 'too_short', 'over_limit', 'conflict',
  'too_big', 'too_long', 'bad_file', 'rights_missing', 'bad_link', 'link_long', 'link_unsupported', 'source_blocked', 'source_failed', 'no_license', 'license_limits', 'license_sharealike', 'start_late',
  'trend_missing', 'trend_locked', 'article_unreadable', 'tiktok_unreadable', 'script', 'script_short', 'script_long', 'script_line', 'script_missing', 'script_chat', 'no_pictures', 'pictures_busy', 'voice', 'image', 'subtitle', 'no_speech', 'no_subject', 'cutout_long', 'in_use',
  'trial_length', 'not_rendered', 'already_published', 'post_locked', 'post_publishing', 'caption_long', 'time_invalid', 'publish_closed',
  'platform_missing', 'platform_locked', 'threads_missing', 'plan_needed', 'tiktok_refused', 'tiktok_not_original', 'reels_closed', 'story_sensitive',
] as const
/** A second try ends the same way: no Coba lagi for these. */
export const FINAL_ERRORS: readonly VideoErrorCode[] = ['reels_closed', 'reel_exists', 'story_sensitive']
export type VideoErrorCode = (typeof VIDEO_ERRORS)[number]
export const isVideoError = (value: unknown): value is VideoErrorCode => VIDEO_ERRORS.some((code) => code === value)

/** What a running job is doing, as a key of video.json `steps`. */
export const JOB_STEPS = ['', 'reading', 'writing', 'dressing', 'voice', 'visuals', 'visuals_waiting', 'rewriting', 'assembling', 'fetching', 'converting', 'painting', 'listening', 'cutting', 'preparing', 'drawing', 'saving'] as const
export type JobStep = (typeof JOB_STEPS)[number]

/** Places where people post videos of their own: what comes from there is someone else's work. */
const SITES = [
  'youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', 'facebook.com', 'fb.watch', 'twitter.com', 'x.com', 'vimeo.com', 'dailymotion.com', 'dai.ly',
  'threads.net', 'threads.com', 'pinterest.com', 'pin.it', 'reddit.com', 'twitch.tv', 'streamable.com',
]
export const isVideoSite = (hostname: string) => {
  const host = hostname.toLowerCase()
  return SITES.some((site) => host === site || host.endsWith(`.${site}`))
}

/** A component the account keeps, for any of its videos. */
export interface SavedComponent { id: string; name: string; media: Component }

const MB = 1024 * 1024
/** What someone may upload (owner, 1 Jan 2027). The `unggah` bucket refuses more than the largest of these by itself. */
export const UPLOAD_LIMITS: Record<AssetKind, { bytes: number; ms: number }> = {
  video: { bytes: 20 * MB, ms: 5 * 60_000 },
  audio: { bytes: 10 * MB, ms: 10 * 60_000 },
  image: { bytes: 10 * MB, ms: 0 },
}
/** What the worker may fetch itself: links, search results and news photos, made smaller before they are kept. */
export const FETCH_BYTES: Record<AssetKind, number> = { video: 200 * MB, audio: 40 * MB, image: 20 * MB }
/** A reel costs what a carousel of this many slides costs, and a free account's reel is one of its free carousels. */
export const REEL_UNITS = 5
/** Instagram takes a reel from 3 seconds. */
export const MIN_RENDER_MS = 3000
/** The same video may be exported again for free this long after the export that was paid for. */
export const EXPORT_WINDOW_MS = 24 * 3_600_000
/** `paid`: credits. `trial`: one of a free account's videos. `reel`: in the price of the Reels it was made as. `repeat`: again within EXPORT_WINDOW_MS. */
export type ExportCharge = 'paid' | 'trial' | 'reel' | 'repeat'
/** What an export would cost now, as the dialog says it: credits, or videos of the free account when `trial`. */
export interface ExportTerms {
  charge: ExportCharge
  cost: number
  left: number
  /** Until when a repeat is free. */
  until: string | null
  /** Exports in 24 hours. */
  perDay: number
  /** None of them is left now. */
  full: boolean
  /** `deleteAt`: when this video and its files go, once a free export was made. */
  trial: { maxSeconds: number; repeats: number; days: number; videos: number; deleteAt: string | null } | null
}
/** Per user in 24 hours; a paid plan has its own number of renders (`periodVideoDaily`). */
export const DAILY_LIMITS: Record<JobKind, number> = { script: 20, reel: 20, render: 30, media: 80, import: 80, voice: 300, image: 30, subtitle: 20, cutout: 30 }

/** Told from the name's ending and the browser's type; the worker looks at the file itself afterwards. */
export function uploadKind(name: string, type: string): AssetKind | null {
  const ending = name.toLowerCase().match(/\.([a-z0-9]{2,4})$/)?.[1] ?? ''
  if (/^(mp4|mov|m4v|webm|mkv)$/.test(ending) || /^video\/(mp4|quicktime|webm|x-m4v|x-matroska)$/.test(type)) return 'video'
  if (/^(mp3|m4a|aac|wav|ogg|opus|flac)$/.test(ending) || /^audio\//.test(type)) return 'audio'
  if (/^(jpe?g|png|webp|avif)$/.test(ending) || /^image\/(jpeg|png|webp|avif)$/.test(type)) return 'image'
  return null
}

/** `pace`: the rate in percent at which each voice reads a reel about as fast as Ardi does, measured 30 Dec 2026; at 0 Gadis takes a third longer. */
export const VOICES = [
  { name: 'id-ID-ArdiNeural', label: 'Ardi', language: 'id', pace: 0 },
  { name: 'id-ID-GadisNeural', label: 'Gadis', language: 'id', pace: 30 },
  { name: 'en-US-AndrewNeural', label: 'Andrew', language: 'en', pace: -25 },
  { name: 'en-US-AvaNeural', label: 'Ava', language: 'en', pace: -20 },
] as const
/** Who can read a reel in this language: an Indonesian voice makes English hard to follow. Mixed text is Indonesian with English words. */
export const voicesFor = (language: string) => VOICES.filter((voice) => voice.language === (language === 'en' ? 'en' : 'id'))
export type VoiceName = (typeof VOICES)[number]['name']
export const isVoice = (value: unknown): value is VoiceName => VOICES.some((voice) => voice.name === value)
export const VOICE_TEXT_MAX = 600
/** A reel that may use TikTok is film for this much of its time; photos, drawings and cards share the rest (owner, 29 Dec 2026). */
export const FILM_SHARE = 0.8
/** What a picture by AI is asked for. */
export const IMAGE_PROMPT_MAX = 600
/** Taking the background away looks at every moment of a film, for about seven seconds a second. */
export const CUTOUT_MAX_MS = 30_000

export interface VideoJob {
  id: string
  kind: JobKind
  status: JobStatus
  step: JobStep
  progress: number
  error: VideoErrorCode | null
  projectId: string | null
  assetId: string | null
  /** script: a ReelDraft. voice: assetId, durationMs, words. subtitle: assetId, language, words timed from the file's start. reel: film, the percentage of it that is film, only when it was to be mostly film. The rest: assetId. */
  result: unknown
  createdAt: string
  /** A render with a post waiting for it (Jadwalkan): when that goes out (UTC), or as soon as it is made. */
  plan: { at: string | null; now: boolean } | null
}

/** A file the editor may use. `url` is the light copy for the preview, for an hour. */
export interface VideoMedia {
  id: string
  kind: AssetKind
  status: 'uploading' | 'processing' | 'ready' | 'failed'
  origin: string
  title: string
  url: string | null
  posterUrl: string | null
  durationMs: number
  width: number
  height: number
  hasAudio: boolean
  waveform: number[]
  credit: string
  sourceUrl: string
  error: VideoErrorCode | null
  /** A file made by taking the background away: what it was made of, where in that it begins, and for a film what makes the painted background see-through. */
  cut?: { from: string; startMs: number; key: ChromaKey | null }
}

export interface VideoRender { url: string; coverUrl: string; durationMs: number; width: number; height: number; bytes: number; revision: number; docKey?: string; renderedAt: string }

/** A song or sound effect everyone may use. `previewUrl` plays it for an hour; `other` has its names in both languages, to find it by. */
export interface MusicTrack { id: string; title: string; creator: string; label: string; durationMs: number; other: string; previewUrl: string | null }
/** A sound effect or moving background of our own library. `previewUrl` plays it for an hour. */
export interface StockItem { id: string; kind: 'audio' | 'video'; group: string; title: string; durationMs: number; previewUrl: string | null; posterUrl: string | null }
/** The name its file goes by among the account's files. */
export const musicTitle = (track: Pick<MusicTrack, 'title' | 'creator'>) => [track.title, track.creator].filter(Boolean).join(' · ')

/** The Instagram post that holds the video of a project. */
export interface ProjectPost { id: string; status: PostStatus; scheduledAt: string | null }
/** Where that post goes; `tiktok` is null while it doesn't. */
export interface PostTargets { instagram: boolean; story: boolean; threads: boolean; tiktok: TikTokOptions | null }
/** What the dialog that schedules it needs: the post there is, the accounts it may go to, and the next free posting times (WIB). */
export interface PostPlan {
  post: ProjectPost | null
  /** Of a plan that hasn't become a post yet, else of the post. */
  targets: PostTargets | null
  platforms: {
    /** Whether a Reels may go to Instagram by itself; without it the video is downloaded or goes elsewhere. */
    reels: boolean
    threads: { username: string | null; link: 'active' | 'needs_reconnect' | 'none' }
    /** Null while TikTok isn't open to this user. */
    tiktok: { name: string | null; link: 'active' | 'needs_reconnect' | 'none' } | null
  }
  slots: string[]
  /** What the next AI caption costs: 0 for a video's first one, null when it takes one of a free account's revisions. */
  captionCost: number | null
}

/** What AI does with a caption: a new one from the video, nicer words, or only the spelling. */
export const CAPTION_TASKS = ['write', 'polish', 'correct'] as const
export type CaptionTask = (typeof CAPTION_TASKS)[number]

export interface VideoProjectSummary {
  id: string
  title: string
  ratio: VideoDoc['ratio']
  durationMs: number
  coverUrl: string | null
  updatedAt: string
  /** The script, reel or render that waits, runs or failed last. */
  job: VideoJob | null
  /** Its script waits to be approved. */
  toApprove: boolean
  /** The MP4: not made yet, up to date, or older than the last change. */
  file: 'none' | 'ready' | 'stale'
  /** The newest post made from it. */
  post: ProjectPost | null
}

/** The picture behind a cover's words: an image, or a film at a moment of its own. */
export interface CoverPicture { assetId: string; atMs: number; focus: { x: number; y: number } }
/** What a cover is made from, so it opens again as it was. `brand`: in the brand kit's colours. */
export interface CoverChoice { slug: string; words: CoverWords; picture: CoverPicture | null; brand: boolean }
/** A cover made from a template. `auto`: drawn with a new Reels, not chosen by the owner yet. */
export interface VideoCover extends CoverChoice { url: string; by: 'owner' | 'auto' }

export interface VideoProjectDetail {
  id: string
  title: string
  doc: VideoDoc
  revision: number
  caption: string
  script: ReelScene[]
  source: { title: string; url: string; source: string } | null
  render: VideoRender | null
  cover: VideoCover | null
  /** The newest of each kind that made it. */
  jobs: VideoJob[]
  /** The script its owner reads, edits and approves before the video is made. */
  draft: ReelDraft | null
  media: VideoMedia[]
}

/** What the script asks a scene to show: the story's own photo, free footage, or an AI picture. */
export const REEL_PICTURES = ['foto_artikel', 'commons_foto', 'commons_video', 'stok', 'gambar_ai'] as const
export type ReelPicture = (typeof REEL_PICTURES)[number]

/** One scene of a reel's script: what is said, what is shown on screen, and what to look for. */
export interface ReelScene {
  id: string
  /** As the subtitles show it. */
  voice: string
  /** The same line with its {shown|spoken} markers, see spoken.ts. */
  say: string
  queries: string[]
  scene: string
  /** The branded product this scene names. Only a picture of exactly that one may stand here. */
  product?: string
  /** What the big text makes of its words: how many from the start are a chapter mark, and the ones that stand out. */
  mark?: { chapter?: number; keys?: string[] }
  picture: ReelPicture
  motion: Motion
  transition: Transition
}

export interface MediaHit {
  /** Unique in one answer. */
  key: string
  provider: 'commons' | 'pexels' | 'pixabay'
  kind: 'image' | 'video'
  title: string
  /** What its maker wrote under it, when the provider hands that out. */
  about?: string
  thumbUrl: string
  /** What the import job fetches; the server only takes it from the provider's own hosts. */
  fileUrl: string
  pageUrl: string
  author: string
  license: string
  width: number
  height: number
  durationMs: number
}
