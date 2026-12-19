import { beforeEach, expect, it, vi } from 'vitest'
import { enqueueContentJob } from '@/lib/content-jobs'
import { instagramLoginMessage } from '@/lib/instagram-login'
import { createContentAction, generateScriptAction } from './content-actions'

vi.mock('@/lib/auth', () => ({ requireAccount: async () => ({ userId: 'user', accountId: 'pra-user' }) }))
vi.mock('next-intl/server', () => ({ getLocale: async () => 'en', getTranslations: async () => (key: string) => key }))
vi.mock('next/cache', () => ({ refresh: vi.fn() }))
vi.mock('@/lib/content-jobs', () => ({ enqueueContentJob: vi.fn(), getContentJob: vi.fn() }))

beforeEach(() => vi.clearAllMocks())

it('asks an owner without the Instagram login for it before a post or a script is made', async () => {
  const needed = { error: instagramLoginMessage('en') }
  await expect(createContentAction({ topic: 'Topic' })).resolves.toEqual(needed)
  await expect(generateScriptAction('00000000-0000-4000-8000-000000000001')).resolves.toEqual(needed)
  expect(enqueueContentJob).not.toHaveBeenCalled()
})
