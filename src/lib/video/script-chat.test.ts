import { beforeEach, describe, expect, it, vi } from 'vitest'

let today = 0
vi.mock('../supabase', async (original) => {
  const query = { select: () => query, eq: () => query, gte: async () => ({ data: null, error: null, count: today }) }
  return { ...await original<typeof import('../supabase')>(), db: () => ({ from: () => query }) }
})
vi.mock('./access', () => ({ canMakeReels: vi.fn(async () => true) }))
vi.mock('../ai', async (original) => ({ ...await original<typeof import('../ai')>(), runLogged: vi.fn((_user: string, _task: string, _input: object, ask: () => Promise<unknown>) => ask()) }))
vi.mock('../boost-job', () => ({ loadBoostSource: vi.fn(async () => ({ story: { title: 'Harga kopi naik', summary: 'Harga kopi naik jadi Rp25.000.', url: '', source: 'Koran', date: '', article: 'Petani di Gayo gagal panen.' } })) }))
vi.mock('./projects', () => ({ loadVideoProject: vi.fn(async () => ({})) }))
vi.mock('./jobs', () => ({ reelDraft: vi.fn(), saveReelDraft: vi.fn() }))
vi.mock('./reel-narration', async (original) => ({ ...await original<typeof import('./reel-narration')>(), askWriters: vi.fn() }))
import { runLogged } from '../ai'
import { loadBoostSource } from '../boost-job'
import { reelDraft, saveReelDraft } from './jobs'
import { askWriters } from './reel-narration'
import { readDraft } from './reel-text'
import { askScriptChat, readScriptAnswer } from './script-chat'

const scope = { userId: 'u', accountId: 'ig' }
const line = (at: number) => `Kalimat ke ${at} ini bercerita soal kopi yang makin mahal.`
const script = Array.from({ length: 8 }, (_, at) => line(at + 1)).join('\n')
const draft = { text: 'lama', length: 'ringkas', thin: false } as const
const found = (jobId: string, extra = {}) => ({ jobId, draft: { ...draft, ...extra }, payload: { trendId: 't', language: 'id' } }) as unknown as Awaited<ReturnType<typeof reelDraft>>
const sent = (call: number) => vi.mocked(askWriters).mock.calls[call][1]
beforeEach(() => {
  vi.clearAllMocks()
  today = 0
  vi.mocked(reelDraft).mockResolvedValue(found('naskah'))
})

describe('an answer of Mimo', () => {
  it('is what he says and the script, without the marks models add', () => {
    expect(readScriptAnswer('**BALASAN:** Sudah lebih santai — enak dibaca.\n\nNASKAH:\n```\n1. Kopi naik.\n# Kenapa?\n- Panen gagal.\n```'))
      .toEqual({ reply: 'Sudah lebih santai, enak dibaca.', script: 'Kopi naik.\n# Kenapa?\nPanen gagal.' })
  })
  it('leaves the script alone when it is only an answer', () => {
    expect(readScriptAnswer('BALASAN: Naskah ini sekitar 45 detik.')).toEqual({ reply: 'Naskah ini sekitar 45 detik.', script: null })
  })
})

describe('the chat about a script', () => {
  it('works on the text on the screen, and keeps the new one with the way back', async () => {
    const next = script.replace(line(1), 'Kopi sekarang mahal banget, ya.')
    vi.mocked(askWriters).mockResolvedValueOnce(`BALASAN: Pembukanya kubuat santai.\nNASKAH:\n${next}`)
    const answer = await askScriptChat(scope, 'p', { text: script, message: ' Terlalu kaku ' })
    expect(answer).toEqual({ text: next, chat: [{ from: 'owner', text: 'Terlalu kaku' }, { from: 'mimo', text: 'Pembukanya kubuat santai.', change: { before: script, after: next } }] })
    expect(sent(0).at(-1)!.content).toContain(script)
    expect(saveReelDraft).toHaveBeenCalledWith('u', 'naskah', { ...draft, ...answer })
    expect(readDraft({ ...draft, ...answer })).toEqual({ ...draft, ...answer })
    expect(vi.mocked(runLogged).mock.calls[0][4]).toMatchObject({ cost: 0 })
  })

  it('changes nothing for a question, and remembers what was said', async () => {
    const chat = [{ from: 'owner', text: 'Halo' }, { from: 'mimo', text: 'Hai', change: { before: 'a', after: 'b' } }]
    vi.mocked(reelDraft).mockResolvedValue(found('naskah', { chat }))
    vi.mocked(askWriters).mockResolvedValueOnce('BALASAN: Sekitar 40 detik.')
    const answer = await askScriptChat(scope, 'p', { text: script, message: 'Berapa lama?' })
    expect(answer).toEqual({ text: script, chat: [...chat, { from: 'owner', text: 'Berapa lama?' }, { from: 'mimo', text: 'Sekitar 40 detik.' }] })
    expect(sent(0).slice(1, 3)).toEqual([{ role: 'user', content: 'Halo' }, { role: 'assistant', content: 'BALASAN: Hai' }])
  })

  it('sends a number nobody gave back once, and names it when it stays', async () => {
    const made = `BALASAN: Ada angkanya.\nNASKAH:\n${script}\nHarganya jadi Rp90.000.`
    vi.mocked(askWriters).mockResolvedValue(made)
    const { chat } = await askScriptChat(scope, 'p', { text: script, message: 'Tambah angka' })
    expect(askWriters).toHaveBeenCalledTimes(2)
    expect(sent(1).at(-1)!.content).toContain('90.000')
    expect(chat.at(-1)!.unsure).toEqual(['90.000'])
  })

  it('takes a number from the story or from the owner without a question', async () => {
    vi.mocked(askWriters).mockResolvedValue(`BALASAN: Sudah.\nNASKAH:\n${script}\nDari Rp25.000, di tempatku jadi Rp90.000.`)
    const { chat } = await askScriptChat(scope, 'p', { text: script, message: 'Di tempatku Rp90.000' })
    expect(askWriters).toHaveBeenCalledTimes(1)
    expect(chat.at(-1)!.unsure).toBeUndefined()
  })

  it('goes by the script alone when the story can no longer be read', async () => {
    vi.mocked(loadBoostSource).mockRejectedValueOnce(new Error('hilang'))
    vi.mocked(askWriters).mockResolvedValueOnce(`BALASAN: Ya.\nNASKAH:\n${script}`)
    const { chat } = await askScriptChat(scope, 'p', { text: script, message: 'Rapikan' })
    expect(sent(0).at(-1)!.content).toContain('Sudah tidak bisa dibuka')
    expect(chat.at(-1)).toEqual({ from: 'mimo', text: 'Ya.' })
  })

  it.each([
    ['a script no video can be made of', 'script_chat', () => vi.mocked(askWriters).mockResolvedValue('BALASAN: Singkat.\nNASKAH:\nKopi naik.')],
    ['the 61st message of a day', 'daily_limit', () => { today = 60 }],
    ['a project that got another script meanwhile', 'script_missing', () => {
      vi.mocked(askWriters).mockResolvedValue(`BALASAN: Ya.\nNASKAH:\n${script}`)
      vi.mocked(reelDraft).mockResolvedValueOnce(found('naskah')).mockResolvedValueOnce(found('baru'))
    }],
  ])('keeps the script as it was for %s', async (_name, code, given) => {
    vi.mocked(askWriters).mockReset()
    given()
    await expect(askScriptChat(scope, 'p', { text: script, message: 'Ubah' })).rejects.toMatchObject({ code })
    expect(saveReelDraft).not.toHaveBeenCalled()
  })
})
