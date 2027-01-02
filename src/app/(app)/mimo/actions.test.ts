import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { default: mimo } = await import('../../../../messages/id/mimo.json')
  return { getTranslations: async (namespace: 'mimo.actions') => createTranslator({ locale: 'id', messages: { mimo }, namespace }) }
})
vi.mock('@/i18n/locale', () => ({ getUserLocale: async () => 'id' }))

import { remainingCredits, trialCredits } from '@/lib/ai'
import { DEFAULT_CATALOG } from '@/lib/billing-catalog-options'
vi.mock('@/lib/billing-catalog', () => ({ getBillingCatalog: vi.fn(async () => ({ version: 1, catalog: DEFAULT_CATALOG })) }))
import { listProductGroups } from '@/lib/assets'
import { requireAccount } from '@/lib/auth'
import { contentCost, TASK_CREDITS, trialLimitMessage } from '@/lib/billing-options'
import { getMessage, getSession, updateBulkCard } from '@/lib/chat'
import type { BulkPlanItem, ChatPart } from '@/lib/chat-options'
import { enqueueContentJob, getContentJobByKey, type ContentJob } from '@/lib/content-jobs'
import { deleteAccountIdea, ensureIdea, getAccountIdea } from '@/lib/ideas'
import { instagramLoginMessage } from '@/lib/instagram-login'
import { cancelBulkAction, saveIdeasAction, startBulkAction } from './actions'

vi.mock('@/lib/auth', () => ({ requireAccount: vi.fn(async () => ({ userId: USER, accountId: ACCOUNT })) }))
vi.mock('@/lib/ai', () => ({ remainingCredits: vi.fn(), trialCredits: vi.fn(), aiErrorMessage: () => 'AI gagal.' }))
vi.mock('@/lib/app-settings', () => ({ getPlan: vi.fn(async () => ({ credits: 10_000 })), trialLimits: vi.fn(async () => ({ maxSlides: 5 })) }))
vi.mock('@/lib/density', () => ({ getDensityDefault: vi.fn(async () => 'ringkas') }))
vi.mock('@/lib/assets', () => ({ listProductGroups: vi.fn() }))
vi.mock('@/lib/chat', () => ({
  getSession: vi.fn(),
  getMessage: vi.fn(),
  deleteSession: vi.fn(),
  discardScript: vi.fn(),
  resolveConfirmation: vi.fn(),
  updateBulkCard: vi.fn(),
}))
vi.mock('@/lib/content-jobs', () => ({ enqueueContentJob: vi.fn(), getContentJobByKey: vi.fn() }))
vi.mock('@/lib/ideas', () => ({ getAccountIdea: vi.fn(), ensureIdea: vi.fn(), deleteAccountIdea: vi.fn() }))
vi.mock('@/lib/posts', () => ({ ContentError: class ContentError extends Error {} }))
vi.mock('next/cache', () => ({ refresh: vi.fn() }))

const USER = 'user-1'
const ACCOUNT = 'ig-1'
const SESSION = '00000000-0000-4000-8000-000000000001'
const MESSAGE = '00000000-0000-4000-8000-000000000002'
const BULK = '00000000-0000-4000-8000-000000000003'
const KEY_A = '11111111-1111-4111-8111-00000000000a'
const KEY_B = '11111111-1111-4111-8111-00000000000b'
const KEY_C = '11111111-1111-4111-8111-00000000000c'
const SAVED = '22222222-2222-4222-8222-000000000001'
const SCRIPT = [
  { label: 'Hook', title: 'Mulai', body: '' },
  { label: 'CTA', title: 'Selesai', body: '' },
]

const item = (key: string, overrides: Partial<BulkPlanItem> = {}): BulkPlanItem => ({
  key, title: `Judul ${key.slice(-1)}`, angle: 'Sudut', pillarId: 'p-promo', ideaId: null, scripted: false, slides: 3, points: ['A', 'B', 'C'], ...overrides,
})
const PLAN = [item(KEY_A), item(KEY_B), item(KEY_C, { ideaId: SAVED, scripted: true, slides: 2, title: 'Tersimpan' })]
const edits = (plan: BulkPlanItem[]) => plan.map(({ key, title, angle }) => ({ key, title, angle }))

function card(overrides: Partial<Extract<ChatPart, { type: 'bulk' }>> = {}) {
  vi.mocked(getMessage).mockResolvedValue({
    id: MESSAGE,
    parts: [{ type: 'bulk', id: BULK, state: 'proposed', plan: PLAN, items: [], errors: [], ...overrides }],
  } as never)
}

describe('saveIdeasAction', () => {
  const idea = (key: string, title: string) => ({ key, title, angle: 'Asal biji', pillarId: null, pillar: null, when: null })
  beforeEach(() => {
    vi.mocked(getSession).mockReset().mockResolvedValue({ id: SESSION } as never)
    vi.mocked(getMessage).mockResolvedValue({ id: MESSAGE, parts: [{ type: 'ideas', title: 'Ide', items: [idea(KEY_A, 'Biji lokal'), idea(KEY_B, 'Seduh V60')] }] } as never)
    vi.mocked(ensureIdea).mockReset().mockResolvedValue()
  })

  it('saves only the picked ideas of the card, with their angle for the script writer', async () => {
    expect(await saveIdeasAction(SESSION, MESSAGE, [KEY_A, KEY_C])).toBeNull()
    expect(vi.mocked(ensureIdea).mock.calls).toEqual([[USER, ACCOUNT, KEY_A, { title: 'Biji lokal', pillarId: null }, 'Sudut konten: Asal biji', null]])
  })

  it('saves nothing for ideas the card does not have', async () => {
    expect(await saveIdeasAction(SESSION, MESSAGE, [KEY_C])).toEqual(expect.any(String))
    expect(ensureIdea).not.toHaveBeenCalled()
  })
})

describe('startBulkAction', () => {
  beforeEach(() => {
    vi.mocked(getSession).mockReset().mockResolvedValue({ id: SESSION } as never)
    card()
    vi.mocked(remainingCredits).mockReset().mockResolvedValue({ remaining: 10_000 } as never)
    vi.mocked(trialCredits).mockReset().mockResolvedValue(null)
    vi.mocked(updateBulkCard).mockReset().mockResolvedValue('ok')
    vi.mocked(getContentJobByKey).mockReset().mockResolvedValue(null)
    vi.mocked(getAccountIdea).mockReset().mockResolvedValue({ id: SAVED, title: 'Tersimpan', pillarId: null, script: SCRIPT })
    vi.mocked(ensureIdea).mockReset().mockResolvedValue()
    vi.mocked(deleteAccountIdea).mockReset().mockResolvedValue()
    vi.mocked(listProductGroups).mockReset().mockResolvedValue([])
    let post = 0
    vi.mocked(enqueueContentJob).mockReset().mockImplementation(async () => `post-${++post}`)
  })

  it('asks for the Instagram login in a placeholder account, leaving the card as proposed', async () => {
    vi.mocked(requireAccount).mockResolvedValueOnce({ userId: USER, accountId: `pra-${USER}` } as never)
    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits([PLAN[0]]))).toBe(instagramLoginMessage('id'))
    expect(updateBulkCard).not.toHaveBeenCalled()
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })

  it('queues every post once approved: new topics write their script and go on to images by themselves', async () => {
    const plan = [{ ...PLAN[0], title: 'Judul baru' }, PLAN[2]]
    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits(plan))).toBeNull()

    expect(updateBulkCard).toHaveBeenNthCalledWith(1, USER, ACCOUNT, MESSAGE, BULK, 'proposed', {
      state: 'starting', plan, settings: { density: 'ringkas', productGroupId: 'auto', referenceId: 'auto' },
    })
    expect(ensureIdea).toHaveBeenCalledWith(USER, ACCOUNT, KEY_A, { title: 'Judul baru', pillarId: 'p-promo' })
    expect(enqueueContentJob).toHaveBeenNthCalledWith(1, USER, ACCOUNT, KEY_A, KEY_A, 'script', {
      density: 'ringkas',
      brief: expect.stringContaining('Tulis tepat 3 slide.'),
      auto: { request: expect.objectContaining({ topic: 'Judul baru', slides: 3, ideaId: KEY_A, pillarId: 'p-promo', density: 'ringkas', format: '4:5' }) },
    }, 'id')
    // A saved script is drawn as it is, with its own slide count.
    expect(enqueueContentJob).toHaveBeenNthCalledWith(2, USER, ACCOUNT, KEY_C, SAVED, 'content', {
      request: expect.objectContaining({ topic: 'Tersimpan', slides: 2, ideaId: SAVED }),
      script: SCRIPT,
      attachmentPath: null,
      attachmentRole: null,
    }, 'id')
    expect(updateBulkCard).toHaveBeenLastCalledWith(USER, ACCOUNT, MESSAGE, BULK, 'starting', {
      state: 'started',
      items: [
        { postId: 'post-1', ideaId: KEY_A, title: 'Judul baru' },
        { postId: 'post-2', ideaId: SAVED, title: 'Tersimpan' },
      ],
      errors: [],
    })
  })

  it('refuses a plan the quota cannot cover, before anything is queued', async () => {
    const total = 2 * (TASK_CREDITS.content_script + contentCost(3)) + contentCost(2)
    vi.mocked(remainingCredits).mockResolvedValue({ remaining: total - 1 } as never)

    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits(PLAN))).toMatch(/^Kuota AI tidak cukup/)
    expect(updateBulkCard).not.toHaveBeenCalled()
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })

  it('lets the free trial start a plan that fits its free carousels, each new script at most 5 slides', async () => {
    // remainingCredits throws for an owner without a paid period: the trial is counted in free carousels instead.
    vi.mocked(remainingCredits).mockRejectedValue(new Error('no period'))
    vi.mocked(trialCredits).mockResolvedValue(3)
    const plan = [item(KEY_A, { slides: 8 }), PLAN[2]]
    card({ plan })

    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits(plan))).toBeNull()
    expect(remainingCredits).not.toHaveBeenCalled()
    expect(enqueueContentJob).toHaveBeenNthCalledWith(1, USER, ACCOUNT, KEY_A, KEY_A, 'script', expect.objectContaining({
      brief: expect.stringContaining('Tulis tepat 5 slide.'),
      auto: { request: expect.objectContaining({ slides: 5 }) },
    }), 'id')
    expect(enqueueContentJob).toHaveBeenCalledTimes(2)
  })

  it.each([
    [0, trialLimitMessage('id')],
    [1, 'Konten gratismu tinggal 1. Hapus beberapa konten dari rencana, atau berlangganan untuk membuat lebih banyak.'],
  ])('with %i free carousels left, refuses a plan of two before anything is queued', async (left, message) => {
    vi.mocked(trialCredits).mockResolvedValue(left)
    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits([PLAN[0], PLAN[1]]))).toBe(message)
    expect(updateBulkCard).not.toHaveBeenCalled()
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })

  it('makes each post in the design picked for it: a Template Carousely set, or Desain AI with its Acuan', async () => {
    const template = { mode: 'template' as const, slug: 'kabar-terkini', original: false, pickedBy: 'ai' as const }
    const plan = [{ ...PLAN[0], design: template }, { ...PLAN[1], design: { mode: 'ai' as const, referenceId: null } }]

    expect(await startBulkAction(SESSION, MESSAGE, BULK, plan.map(({ key, title, angle, design }) => ({ key, title, angle, design })))).toBeNull()
    expect(ensureIdea).toHaveBeenCalledWith(USER, ACCOUNT, KEY_A, { title: PLAN[0].title, pillarId: 'p-promo' })
    expect(enqueueContentJob).toHaveBeenNthCalledWith(1, USER, ACCOUNT, KEY_A, KEY_A, 'content', {
      template: { slug: 'kabar-terkini', original: false, aiPhotos: true, pickedBy: 'ai' },
      density: 'ringkas',
      attachmentPath: null,
      attachmentRole: null,
      brief: expect.stringContaining('Tulis tepat 3 slide.'),
    }, 'id')
    expect(enqueueContentJob).toHaveBeenNthCalledWith(2, USER, ACCOUNT, KEY_B, KEY_B, 'script', expect.objectContaining({
      auto: { request: expect.objectContaining({ referenceId: null }) },
    }), 'id')
  })

  it.each(['auto', null, SAVED])('saves shared choices and forwards product %s to both new and saved scripts', async (productGroupId) => {
    vi.mocked(listProductGroups).mockResolvedValue([{ id: SAVED, title: 'Kopi', description: '', imageCount: 1, photos: [] }])
    const settings = { density: 'padat', productGroupId }
    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits(PLAN), settings)).toBeNull()
    expect(updateBulkCard).toHaveBeenNthCalledWith(1, USER, ACCOUNT, MESSAGE, BULK, 'proposed', {
      state: 'starting', plan: PLAN, settings: { ...settings, referenceId: 'auto' },
    })
    expect(enqueueContentJob).toHaveBeenNthCalledWith(1, USER, ACCOUNT, KEY_A, KEY_A, 'script', expect.objectContaining({
      density: 'padat', auto: { request: expect.objectContaining(settings) },
    }), 'id')
    expect(enqueueContentJob).toHaveBeenNthCalledWith(3, USER, ACCOUNT, KEY_C, SAVED, 'content', expect.objectContaining({
      request: expect.objectContaining(settings), script: SCRIPT,
    }), 'id')
    if (productGroupId === SAVED) expect(listProductGroups).toHaveBeenCalledWith(USER, ACCOUNT)
    else expect(listProductGroups).not.toHaveBeenCalled()
  })

  it.each([
    null,
    { density: 'unknown', productGroupId: 'auto' },
    { density: 'ringkas', productGroupId: 'invalid' },
    { density: 'ringkas', productGroupId: SAVED },
  ])('rejects invalid or unavailable choices before starting: %j', async (settings) => {
    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits(PLAN), settings)).toBeTypeOf('string')
    expect(updateBulkCard).not.toHaveBeenCalled()
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })

  it('resumes with approved settings even when a new client sends different choices', async () => {
    const settings = { density: 'lengkap' as const, productGroupId: null }
    card({ state: 'starting', plan: [PLAN[0]], settings })
    expect(await startBulkAction(SESSION, MESSAGE, BULK, [], { density: 'padat', productGroupId: 'auto' })).toBeNull()
    expect(enqueueContentJob).toHaveBeenCalledWith(USER, ACCOUNT, KEY_A, KEY_A, 'script', expect.objectContaining({
      density: 'lengkap', auto: { request: expect.objectContaining(settings) },
    }), 'id')
  })

  it('keeps approved settings when retrying a plan whose jobs all failed to queue', async () => {
    const settings = { density: 'lengkap' as const, productGroupId: null }
    card({ settings, plan: [PLAN[0]] })
    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits([PLAN[0]]))).toBeNull()
    expect(enqueueContentJob).toHaveBeenCalledWith(USER, ACCOUNT, KEY_A, KEY_A, 'script', expect.objectContaining({
      density: 'lengkap', auto: { request: expect.objectContaining(settings) },
    }), 'id')
  })

  it('starts nothing twice: another click already moved the card', async () => {
    vi.mocked(updateBulkCard).mockResolvedValueOnce('already')

    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits(PLAN))).toBeNull()
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })

  it('finishes a card left starting from its saved plan, finding what was already queued', async () => {
    card({ state: 'starting', plan: [PLAN[0], PLAN[1]] })
    vi.mocked(getContentJobByKey).mockImplementation(async (_user, _account, key) =>
      key === KEY_A ? ({ post_id: 'post-a', idea_id: KEY_A } as ContentJob) : null)

    expect(await startBulkAction(SESSION, MESSAGE, BULK, [])).toBeNull()

    expect(remainingCredits).not.toHaveBeenCalled()
    expect(enqueueContentJob).toHaveBeenCalledTimes(1)
    expect(enqueueContentJob).toHaveBeenCalledWith(USER, ACCOUNT, KEY_B, KEY_B, 'script', expect.any(Object), 'id')
    expect(updateBulkCard).toHaveBeenLastCalledWith(USER, ACCOUNT, MESSAGE, BULK, 'starting', expect.objectContaining({
      state: 'started',
      items: [expect.objectContaining({ postId: 'post-a' }), expect.objectContaining({ postId: 'post-1' })],
    }))
  })

  it('removes a new idea whose job could not be queued, and keeps the plan when nothing was', async () => {
    vi.mocked(enqueueContentJob).mockRejectedValue(new Error('boom'))

    const error = await startBulkAction(SESSION, MESSAGE, BULK, edits([PLAN[0]]))

    expect(error).toBe('Judul a: Gagal diantrekan. Coba lagi.')
    expect(deleteAccountIdea).toHaveBeenCalledWith(USER, ACCOUNT, KEY_A)
    expect(updateBulkCard).toHaveBeenLastCalledWith(USER, ACCOUNT, MESSAGE, BULK, 'starting', { state: 'proposed', errors: [error] })
  })

  it('rejects edits that are not on the plan, and cards that are not the owner\'s', async () => {
    expect(await startBulkAction(SESSION, MESSAGE, BULK, [{ key: 'other', title: 'x', angle: '' }])).toBe('Rencana tidak valid. Muat ulang halaman.')
    expect(await startBulkAction(SESSION, MESSAGE, 'bukan-uuid', edits(PLAN))).toBe('Pesan tidak ditemukan. Muat ulang halaman.')
    vi.mocked(getSession).mockResolvedValue(null)
    expect(await startBulkAction(SESSION, MESSAGE, BULK, edits(PLAN))).toBe('Pesan tidak ditemukan. Muat ulang halaman.')
    expect(enqueueContentJob).not.toHaveBeenCalled()
  })
})

describe('cancelBulkAction', () => {
  beforeEach(() => {
    vi.mocked(getSession).mockReset().mockResolvedValue({ id: SESSION } as never)
    vi.mocked(updateBulkCard).mockReset().mockResolvedValue('ok')
  })

  it('cancels a proposed plan only', async () => {
    card()
    expect(await cancelBulkAction(SESSION, MESSAGE, BULK)).toBeNull()
    expect(updateBulkCard).toHaveBeenCalledWith(USER, ACCOUNT, MESSAGE, BULK, 'proposed', { state: 'cancelled' })

    vi.mocked(updateBulkCard).mockClear()
    card({ state: 'started' })
    expect(await cancelBulkAction(SESSION, MESSAGE, BULK)).toBeNull()
    expect(updateBulkCard).not.toHaveBeenCalled()
  })
})
