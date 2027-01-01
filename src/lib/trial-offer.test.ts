import { beforeEach, describe, expect, it, vi } from 'vitest'

const maybeSingle = vi.fn()
vi.mock('next/cache', () => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }))
vi.mock('./supabase', async (original) => ({
  ...(await original<typeof import('./supabase')>()),
  db: () => ({ from: () => ({ select: () => ({ maybeSingle }) }) }),
}))

const { getTrialOffer } = await import('./trial-offer')

describe('getTrialOffer', () => {
  beforeEach(() => { maybeSingle.mockReset() })

  it('adds the bonus carousels to the first ones, from Admin', async () => {
    maybeSingle.mockResolvedValue({ data: { trial_contents: 2, trial_contents_bonus: 0, trial_chat_messages: 5 }, error: null })
    expect(await getTrialOffer()).toEqual({ contents: 2, chats: 5 })
    maybeSingle.mockResolvedValue({ data: { trial_contents: 4, trial_contents_bonus: 2, trial_chat_messages: 0 }, error: null })
    expect(await getTrialOffer()).toEqual({ contents: 6, chats: 0 })
  })

  it('promises no numbers when the settings cannot be read, instead of the defaults', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'down' } })
    expect(await getTrialOffer()).toEqual({ contents: 0, chats: 0 })
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
  })
})
