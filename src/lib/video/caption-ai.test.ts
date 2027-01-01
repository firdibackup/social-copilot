import { beforeEach, describe, expect, it, vi } from 'vitest'
import { runLogged } from '../ai'
import { getCurrentPeriod } from '../billing'
import { chatCompletion } from '../nine-router'
import { captionCost, captionMaterial, writeReelCaption } from './caption-ai'
import { emptyDoc } from './defaults'
import type { VideoDoc } from './doc'
import { loadVideoProject } from './projects'

let counts: number[]
vi.mock('../supabase', () => {
  const query = (): unknown => new Proxy({}, {
    get: (_, name) => (name === 'then' ? (done: (value: unknown) => unknown) => Promise.resolve({ count: counts.shift(), error: null }).then(done) : () => query()),
  })
  return { db: () => ({ from: query }), unwrap: (answer: unknown) => answer }
})
vi.mock('../ai', async (original) => ({ ...await original<typeof import('../ai')>(), loadBrandContext: vi.fn(async () => null), runLogged: vi.fn((_user, _task, _input, ask: () => unknown) => ask()) }))
vi.mock('../billing', () => ({ getCurrentPeriod: vi.fn(async () => ({})) }))
vi.mock('../billing-catalog', () => ({ getBillingCatalog: vi.fn(async () => ({ catalog: { rates: { caption_edit: 1 } } })) }))
vi.mock('../brand', () => ({ getContentLanguage: vi.fn(async () => 'id') }))
vi.mock('../nine-router', () => ({ chatCompletion: vi.fn(async () => '{"caption":"Kopi enak dimulai dari bijinya."}') }))
vi.mock('./projects', () => ({ loadVideoProject: vi.fn() }))

const scope = { userId: 'u1', accountId: 'ig1' }
const doc = { ...emptyDoc(), captions: { ...emptyDoc().captions, words: ['Biji', 'kopi', 'baru'].map((text, i) => ({ text, startMs: i * 300, endMs: i * 300 + 200 })) } } as VideoDoc
const source = { title: 'Harga kopi naik', source: 'Antara' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(loadVideoProject).mockResolvedValue({ title: 'Uji', doc, source } as Awaited<ReturnType<typeof loadVideoProject>>)
})

describe('the AI caption of a video', () => {
  it('is written from what the video says, and the first one is free', async () => {
    counts = [0, 0]
    await expect(writeReelCaption(scope, 'p1', { task: 'write' }, 'id')).resolves.toBe('Kopi enak dimulai dari bijinya.')
    expect(JSON.stringify(vi.mocked(chatCompletion).mock.calls[0][0])).toContain('Biji kopi baru')
    expect(vi.mocked(runLogged).mock.calls[0].at(-1)).toEqual({ cost: 0 })
  })

  it('costs a caption edit after that, or once a day of free ones is used', async () => {
    counts = [1, 1]
    await writeReelCaption(scope, 'p1', { task: 'correct', caption: 'kopi enk' }, 'id')
    expect(vi.mocked(runLogged).mock.calls[0].at(-1)).toEqual({})
    counts = [0, 20]
    await expect(captionCost('u1', 'p1')).resolves.toBe(1)
    counts = [1, 1]
    vi.mocked(getCurrentPeriod).mockResolvedValueOnce(null)
    await expect(captionCost('u1', 'p1')).resolves.toBeNull()
  })

  it('needs a caption to polish, and a task it knows', async () => {
    await expect(writeReelCaption(scope, 'p1', { task: 'polish', caption: ' ' }, 'id')).rejects.toMatchObject({ code: 'invalid_doc' })
    await expect(writeReelCaption(scope, 'p1', { task: 'hapus', caption: 'x' }, 'id')).rejects.toMatchObject({ code: 'invalid_doc' })
    expect(runLogged).not.toHaveBeenCalled()
  })

  it('names the story, what is said and what is shown', () => {
    expect(captionMaterial('Uji', { ...doc, texts: [{ text: 'Harga  naik' }, { text: 'Harga naik' }] as VideoDoc['texts'] }, source))
      .toBe('Judul proyek: Uji\n\nBerita yang dibahas: Harga kopi naik (Antara)\n\nYang diucapkan:\nBiji kopi baru\n\nTeks di layar:\nHarga naik')
  })
})
