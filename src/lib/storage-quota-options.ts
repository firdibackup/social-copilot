import type { Locale } from '@/i18n/locale-config'
import id from '../../messages/id/assets.json'
import en from '../../messages/en/assets.json'
/**
 * Client-safe storage limits and sizes. The per-user quota is read only in storage-quota.ts (server-only); Aset shows
 * it with what is used and left (`StorageOverview`). Error messages carry no numbers.
 */

/** Largest file the app stores. Browser and server pipelines compress below it; the server rejects anything above. */
export const MAX_STORED_BYTES = 2 * 1024 * 1024

/** Stable signal for structured errors; legacy string responses remain supported in both languages. */
export const STORAGE_FULL_CODE = 'storage_full'

/** Indonesian compatibility export for existing callers. */
export const STORAGE_FULL_MESSAGE = id.storage.full

/** Localized copy for action responses. */
export const storageFullMessage = (locale: Locale = 'id') => (locale === 'en' ? en : id).storage.full
export const fileTooLargeMessage = (locale: Locale = 'id') => (locale === 'en' ? en : id).storage.fileTooLarge

/** What a user stores and may store, in bytes, across all of their accounts. */
export interface StorageOverview {
  used: number
  /** The part of `used` that is the video editor's. */
  video: number
  quota: number
  /** A free account's room for video files, apart from `quota`; null on a plan, which has one room for everything. */
  videoQuota: number | null
}

export interface StorageRoom {
  kind: 'all' | 'photos' | 'video'
  used: number
  quota: number
  left: number
  percent: number
  state: 'ok' | 'low' | 'full'
}

const LOW_PERCENT = 80

function room(kind: StorageRoom['kind'], used: number, quota: number): StorageRoom {
  const left = Math.max(0, quota - used)
  // Whole percents, and 100 only once nothing fits any more.
  const percent = left === 0 ? 100 : Math.min(99, Math.round((used / quota) * 100))
  return { kind, used, quota, left, percent, state: left === 0 ? 'full' : percent >= LOW_PERCENT ? 'low' : 'ok' }
}

/** The rooms that fill up on their own: one on a plan, photos and video apart on a free account. */
export const storageRooms = ({ used, video, quota, videoQuota }: StorageOverview): StorageRoom[] =>
  videoQuota === null ? [room('all', used, quota)] : [room('photos', Math.max(0, used - video), quota), room('video', video, videoQuota)]

/** In MB with at most one decimal; something small is never shown as 0. */
export function formatStorage(bytes: number, locale: Locale): string {
  const megabytes = bytes / (1024 * 1024)
  const shown = megabytes > 0 ? Math.max(0.1, megabytes) : 0
  return `${new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'id-ID', { maximumFractionDigits: 1 }).format(shown)} MB`
}
