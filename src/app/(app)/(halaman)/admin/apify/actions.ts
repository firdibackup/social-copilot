'use server'

import { getTranslations } from 'next-intl/server'
import { refresh } from 'next/cache'
import { logAdminAction } from '@/lib/admin'
import { APIFY_KEY_SLOTS, readApifyToken, type ApifyKeySlot } from '@/lib/apify-key-options'
import { checkApifyKeysNow, deleteApifyKey, saveApifyKey, setApifyKeyActive } from '@/lib/apify-keys'
import { requireAdmin } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import type { FormState } from '../actions'

const failed = (error: string): FormState => ({ error, success: null })

const readSlot = (formData: FormData): ApifyKeySlot | null => {
  const slot = Number(formData.get('slot'))
  return APIFY_KEY_SLOTS.find((value) => value === slot) ?? null
}

/** A new or replaced Apify key. Stored encrypted; the token is never echoed, logged or put in admin_log. */
export async function saveApifyKeyAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const t = await getTranslations('admin')
  const admin = await requireAdmin()
  const slot = readSlot(formData)
  const token = readApifyToken(String(formData.get('token') ?? ''))
  if (!slot || !token) return failed(t('apify.invalid'))
  try {
    await saveApifyKey(admin.id, slot, token)
  } catch (error) {
    console.error('[admin] kunci Apify gagal disimpan:', describeError(error))
    return failed(t('apify.saveFailed'))
  }
  await logAdminAction(admin, 'save_settings', null, { apifyKey: slot, change: 'diganti' })
  refresh()
  return { error: null, success: t('apify.saved') }
}

/** Aktifkan/Nonaktifkan, Hapus and Cek sekarang: `intent` says which. */
export async function apifyKeyAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const t = await getTranslations('admin')
  const admin = await requireAdmin()
  const intent = String(formData.get('intent') ?? '')
  const slot = readSlot(formData)
  try {
    if (intent === 'check') {
      await checkApifyKeysNow()
    } else if (slot && (intent === 'on' || intent === 'off')) {
      await setApifyKeyActive(admin.id, slot, intent === 'on')
      await logAdminAction(admin, 'save_settings', null, { apifyKey: slot, change: intent === 'on' ? 'aktif' : 'nonaktif' })
    } else if (slot && intent === 'delete') {
      await deleteApifyKey(slot)
      await logAdminAction(admin, 'save_settings', null, { apifyKey: slot, change: 'dihapus' })
    } else {
      return failed(t('apify.saveFailed'))
    }
  } catch (error) {
    console.error('[admin] aksi kunci Apify gagal:', describeError(error))
    return failed(t('apify.saveFailed'))
  }
  refresh()
  return { error: null, success: intent === 'check' ? t('apify.checked') : null }
}
