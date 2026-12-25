'use server'

import { getTranslations } from 'next-intl/server'
import { refresh } from 'next/cache'
import { logAdminAction } from '@/lib/admin'
import { saveImageChannels } from '@/lib/app-settings'
import { requireAdmin } from '@/lib/auth'
import { describeError } from '@/lib/errors'
import { deleteGeminiLogin, getGeminiLoginInfo, requestGeminiLogin, saveGeminiLogin } from '@/lib/gemini-login'
import { LOGIN_MODES, parseLoginForm, type LoginMode } from '@/lib/gemini-login-options'
import { saveGeminiCookie } from '@/lib/gemini-vps'
import { parseChannelForm, readCookieHeader } from '@/lib/image-channel-options'
import type { FormState } from '../actions'

const failed = (error: string): FormState => ({ error, success: null })

/** Mode, order, which channels are on and the 9Router models of Admin › Saluran gambar. */
export async function saveImageChannelsAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const t = await getTranslations('admin')
  const admin = await requireAdmin()
  const parsed = parseChannelForm(Object.fromEntries(formData.entries()))
  if ('error' in parsed) return failed(t(`imageChannels.form.errors.${parsed.error}`))
  try {
    await saveImageChannels(admin.id, parsed.config)
  } catch (error) {
    console.error('[admin] saluran gambar gagal disimpan:', describeError(error))
    return failed(t('imageChannels.form.saveFailed'))
  }
  await logAdminAction(admin, 'save_settings', null, { imageChannels: parsed.config })
  refresh()
  return { error: null, success: t('imageChannels.form.saved') }
}

/** `version` is the saved cookie's, which the form follows until the worker has applied and checked it. */
export type CookieFormState = FormState & { version?: number }

/** A new gemini.google.com cookie for Google Gemini VPS. Stored encrypted; never echoed, logged or put in admin_log. */
export async function saveGeminiCookieAction(_previous: CookieFormState, formData: FormData): Promise<CookieFormState> {
  const t = await getTranslations('admin')
  const admin = await requireAdmin()
  const header = readCookieHeader(String(formData.get('cookie') ?? ''))
  if (!header) return failed(t('imageChannels.cookie.invalid'))
  let version: number
  try {
    version = await saveGeminiCookie(admin.id, header)
  } catch (error) {
    console.error('[admin] cookie Gemini gagal disimpan:', describeError(error))
    return failed(t('imageChannels.cookie.saveFailed'))
  }
  await logAdminAction(admin, 'save_settings', null, { geminiCookie: 'diganti' })
  refresh()
  return { error: null, success: null, version }
}

/** The Google account Google Gemini VPS signs in with by itself. Encrypted; the password and key are never echoed or logged. */
export async function saveGeminiLoginAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const t = await getTranslations('admin')
  const admin = await requireAdmin()
  try {
    const current = await getGeminiLoginInfo()
    const parsed = parseLoginForm(Object.fromEntries(formData.entries()), current?.hasPassword ?? false)
    if ('error' in parsed) return failed(t(`imageChannels.login.errors.${parsed.error}`))
    await saveGeminiLogin(admin.id, parsed.form)
  } catch (error) {
    console.error('[admin] data login Google gagal disimpan:', describeError(error))
    return failed(t('imageChannels.login.saveFailed'))
  }
  await logAdminAction(admin, 'save_settings', null, { geminiLogin: 'disimpan' })
  refresh()
  return { error: null, success: t('imageChannels.login.saved') }
}

/** Login sekarang (`otomatis`) or Buka browser VPS (`bantuan`): the worker starts it within a minute. */
export async function requestGeminiLoginAction(_previous: FormState, formData: FormData): Promise<FormState> {
  const t = await getTranslations('admin')
  const admin = await requireAdmin()
  const mode = String(formData.get('mode') ?? '') as LoginMode
  if (!LOGIN_MODES.includes(mode)) return failed(t('imageChannels.login.saveFailed'))
  try {
    await requestGeminiLogin(admin.id, mode)
  } catch (error) {
    console.error('[admin] login Google gagal diminta:', describeError(error))
    return failed(t('imageChannels.login.saveFailed'))
  }
  await logAdminAction(admin, 'save_settings', null, { geminiLogin: mode })
  refresh()
  return { error: null, success: null }
}

export async function deleteGeminiLoginAction(): Promise<FormState> {
  const t = await getTranslations('admin')
  const admin = await requireAdmin()
  try {
    await deleteGeminiLogin()
  } catch (error) {
    console.error('[admin] data login Google gagal dihapus:', describeError(error))
    return failed(t('imageChannels.login.saveFailed'))
  }
  await logAdminAction(admin, 'save_settings', null, { geminiLogin: 'dihapus' })
  refresh()
  return { error: null, success: t('imageChannels.login.deleted') }
}
