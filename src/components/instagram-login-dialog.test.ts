import { afterEach, describe, expect, it, vi } from 'vitest'
import { instagramLoginMessage } from '@/lib/instagram-login'
import { confirmDialog } from './confirm-dialog'
import { isInstagramLoginNeeded, showInstagramLoginDialog } from './instagram-login-dialog'

vi.mock('./confirm-dialog', () => ({ confirmDialog: vi.fn() }))

afterEach(() => vi.unstubAllGlobals())

describe('the Instagram login dialog', () => {
  it('opens only for its own answer, in both languages', () => {
    expect(isInstagramLoginNeeded(instagramLoginMessage('id'))).toBe(true)
    expect(isInstagramLoginNeeded(new Error(` ${instagramLoginMessage('en')} `))).toBe(true)
    for (const error of [null, undefined, '', 'Kuota AI tidak cukup.', {}]) expect(isInstagramLoginNeeded(error)).toBe(false)
  })

  it('starts the login when the owner agrees, and stays on the page otherwise', async () => {
    const assign = vi.fn()
    vi.stubGlobal('window', { location: { assign } })
    vi.mocked(confirmDialog).mockResolvedValueOnce(false)
    await showInstagramLoginDialog()
    expect(assign).not.toHaveBeenCalled()
    vi.mocked(confirmDialog).mockResolvedValueOnce(true)
    await showInstagramLoginDialog()
    expect(assign).toHaveBeenCalledWith('/api/auth/instagram/start')
  })
})
