import 'server-only'
import type { Locale } from '@/i18n/locale-config'
import { trialLimits } from './app-settings'
import { getCurrentPeriod } from './billing'
import { getBillingCatalog } from './billing-catalog'
import { periodStorageMb } from './billing-catalog-options'
import { MAX_STORED_BYTES, STORAGE_FULL_CODE, storageFullMessage, fileTooLargeMessage, type StorageOverview } from './storage-quota-options'
import { db } from './supabase'

const MB = 1024 * 1024

/**
 * The user's storage across all of their accounts: their plan's (Admin › Paket & kredit) while a paid period covers
 * now, else the free plan's (Admin › Paket gratis).
 */
export async function storageQuotaBytes(userId: string): Promise<number> {
  const period = await getCurrentPeriod(userId)
  if (!period) return (await trialLimits()).storageMb * MB
  return periodStorageMb((await getBillingCatalog()).catalog, period.plan) * MB
}

/** The user's storage is full. Its message is safe to show and carries no numbers. */
export class StorageFullError extends Error {
  override name = 'StorageFullError'
  readonly code = STORAGE_FULL_CODE
  constructor(locale: Locale = 'id') {
    super(storageFullMessage(locale))
  }
}

/** The file is above the per-file limit even after compression. */
export class FileTooLargeError extends Error {
  override name = 'FileTooLargeError'
  constructor(locale: Locale = 'id') {
    super(fileTooLargeMessage(locale))
  }
}

export async function storageUsed(userId: string): Promise<number> {
  const { data, error } = await db().rpc('storage_used', { p_user_id: userId })
  if (error) throw new Error(`Supabase: ${error.message}`)
  return Number(data ?? 0)
}

/** What Aset shows, and what uploads are checked against. */
export async function storageOverview(userId: string): Promise<StorageOverview> {
  const videoUsed = async () => {
    const { data, error } = await db().rpc('video_storage_used', { p_user_id: userId })
    if (error) throw new Error(`Supabase: ${error.message}`)
    return Number(data ?? 0)
  }
  const [used, video, quota, period] = await Promise.all([storageUsed(userId), videoUsed(), storageQuotaBytes(userId), getCurrentPeriod(userId)])
  return { used, video, quota, videoQuota: period ? null : (await trialLimits()).videoStorageMb * MB }
}

/**
 * Whether `incoming` more bytes still fit. Lowering a quota deletes nothing: a user above it only can't add files.
 * A free account's video files have room of their own (`place`); a plan has one room for everything.
 * Unreadable usage or quota fails open: a Storage hiccup shouldn't block work.
 */
export async function hasStorageRoom(userId: string, incoming = 0, place: 'media' | 'video' = 'media'): Promise<boolean> {
  try {
    const { used, video, quota, videoQuota } = await storageOverview(userId)
    if (videoQuota === null) return used + incoming <= quota
    return place === 'video' ? video + incoming <= videoQuota : used - video + incoming <= quota
  } catch (error) {
    console.error('[storage] pemakaian tidak terbaca:', error instanceof Error ? error.message : error)
    return true
  }
}

/** Run before every user-owned upload. Throws FileTooLargeError or StorageFullError. */
export async function assertStorageAvailable(userId: string, bytes: number, locale: Locale = 'id'): Promise<void> {
  if (bytes > MAX_STORED_BYTES) throw new FileTooLargeError(locale)
  if (!(await hasStorageRoom(userId, bytes))) {
    console.warn('[storage] kuota penuh, unggahan ditolak:', userId)
    throw new StorageFullError(locale)
  }
}

/** Ids of the user's AI images that no post, thread or slide uses, oldest first: what Aset suggests deleting. */
export async function listCleanupCandidates(userId: string, limit = 100): Promise<string[]> {
  const { data, error } = await db().rpc('storage_cleanup_candidates', { p_user_id: userId, p_limit: limit })
  if (error) throw new Error(`Supabase: ${error.message}`)
  return ((data ?? []) as { id: string }[]).map((row) => row.id)
}
