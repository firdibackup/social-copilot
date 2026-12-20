import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAccount } from '@/lib/auth'
import { db } from '@/lib/supabase'
import { forgetCancelledEdit } from '@/lib/slide-edit-jobs'
import { POST } from './route'

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => {
    const { createTranslator } = await import('next-intl')
    const { default: editor } = await import('../../../../../messages/id/editor.json')
    return createTranslator({ locale: 'id', messages: { editor }, namespace: namespace as 'editor.routecancel' })
  },
}))
vi.mock('@/lib/auth', () => ({ requireAccount: vi.fn() }))
vi.mock('@/lib/supabase', async original => ({ ...(await original<typeof import('@/lib/supabase')>()), db: vi.fn() }))
vi.mock('@/lib/slide-edit-jobs', () => ({ forgetCancelledEdit: vi.fn(async () => {}) }))
const rpc = vi.fn()
const postId = '00000000-0000-4000-8000-000000000001'
const id = '00000000-0000-4000-8000-000000000002'
const request = (input: unknown, origin = 'https://app.example') => new Request('https://app.example/api/generation/cancel', {
  method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(input),
})

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requireAccount).mockResolvedValue({ userId: 'owner', accountId: 'instagram' })
  vi.mocked(db).mockReturnValue({ rpc } as never)
  rpc.mockResolvedValue({ data: true, error: null })
})

describe('cancel generation endpoint', () => {
  it('rejects cross-origin cancellation before accessing the account', async () => {
    expect((await POST(request({ postId, target: 'content' }, 'https://other.example'))).status).toBe(403)
    expect(requireAccount).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('pins ownership to the authenticated user and connected account', async () => {
    const response = await POST(request({ postId, target: 'slide', id, userId: 'other', accountId: 'other' }))
    expect(await response.json()).toEqual({ cancelled: true })
    expect(rpc).toHaveBeenCalledWith('cancel_generation', {
      p_user_id: 'owner', p_account_id: 'instagram', p_post_id: postId, p_target: 'slide', p_id: id,
    })
  })

  it('clears up after a revision cancelled while it waited, and only then', async () => {
    vi.mocked(forgetCancelledEdit).mockRejectedValue(new Error('storage'))
    expect(await (await POST(request({ postId, target: 'edit', id }))).json()).toEqual({ cancelled: true })
    expect(forgetCancelledEdit).toHaveBeenCalledExactlyOnceWith('owner', id)
    rpc.mockResolvedValue({ data: false, error: null })
    await POST(request({ postId, target: 'edit', id }))
    expect(forgetCancelledEdit).toHaveBeenCalledOnce()
  })

  it('rejects malformed ids and unsupported targets', async () => {
    for (const input of [{ postId, target: 'edit' }, { postId: 'invalid', target: 'content' }, { postId, target: 'everything' }]) {
      expect((await POST(request(input))).status).toBe(400)
    }
    expect(rpc).not.toHaveBeenCalled()
  })

  it('reports a completed or unavailable operation without claiming cancellation', async () => {
    rpc.mockResolvedValue({ data: false, error: null })
    expect(await (await POST(request({ postId, target: 'images' }))).json()).toEqual({ cancelled: false })
  })
})
