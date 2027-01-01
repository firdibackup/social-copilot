import { describe, expect, it } from 'vitest'
import {
  ANTIGRAVITY_MODEL,
  CHATGPT_MODEL,
  channelOrder,
  groupTurn,
  cookieProgress,
  classifyGeminiVps,
  parseChannelForm,
  quotaMayReplace,
  readChannelConfig,
  readCookieHeader,
  skipUntil,
  type ChannelErrorKind,
} from './image-channel-options'

const NOW = new Date('2026-12-25T10:00:00.000Z')
const FORM = {
  mode: 'prioritas',
  order: 'gemini_vps,antigravity,chatgpt',
  enabled_gemini_vps: 'on',
  enabled_antigravity: 'on',
  enabled_chatgpt: 'on',
  model_antigravity: '',
  model_chatgpt: '',
}

describe('readChannelConfig', () => {
  it('starts with the owner funnel and keeps the image model chosen before channels existed', () => {
    expect(readChannelConfig(null, 'cx/gpt-image-2.5')).toEqual({
      mode: 'prioritas',
      order: ['gemini_vps', 'antigravity', 'chatgpt'],
      enabled: { gemini_vps: true, antigravity: true, chatgpt: true },
      models: { antigravity: ANTIGRAVITY_MODEL, chatgpt: 'cx/gpt-image-2.5' },
    })
  })

  it('puts a channel missing from a stored order last and drops unknown ones', () => {
    const config = readChannelConfig({ mode: 'round_robin', order: ['chatgpt', 'lain', 'chatgpt'], enabled: { antigravity: false } })
    expect(config.mode).toBe('round_robin')
    expect(config.order).toEqual(['chatgpt', 'gemini_vps', 'antigravity'])
    expect(config.enabled).toEqual({ gemini_vps: true, antigravity: false, chatgpt: true })
  })

  it('does not use the Gemini model for the ChatGPT channel', () => {
    expect(readChannelConfig(null, ANTIGRAVITY_MODEL).models.chatgpt).toBe(CHATGPT_MODEL)
  })
})

describe('parseChannelForm', () => {
  it('reads the form, an empty model field taking the default', () => {
    expect(parseChannelForm({ ...FORM, mode: 'round_robin', enabled_chatgpt: undefined, model_chatgpt: 'cx/gpt-image-2.5' })).toEqual({
      config: {
        mode: 'round_robin',
        order: ['gemini_vps', 'antigravity', 'chatgpt'],
        enabled: { gemini_vps: true, antigravity: true, chatgpt: false },
        models: { antigravity: ANTIGRAVITY_MODEL, chatgpt: 'cx/gpt-image-2.5' },
      },
    })
  })

  it('refuses a bad mode, order or model, and every channel off', () => {
    expect(parseChannelForm({ ...FORM, mode: 'acak' })).toEqual({ error: 'mode' })
    expect(parseChannelForm({ ...FORM, order: 'chatgpt,chatgpt,gemini_vps' })).toEqual({ error: 'order' })
    expect(parseChannelForm({ ...FORM, order: 'chatgpt,antigravity' })).toEqual({ error: 'order' })
    expect(parseChannelForm({ ...FORM, model_antigravity: 'gemini image' })).toEqual({ error: 'model' })
    expect(parseChannelForm({ ...FORM, enabled_gemini_vps: undefined, enabled_antigravity: undefined, enabled_chatgpt: undefined })).toEqual({ error: 'none' })
  })
})

describe('channelOrder', () => {
  const config = readChannelConfig(null)

  it('always starts at the first channel in prioritas mode', () => {
    expect(channelOrder(config, 5)).toEqual(['gemini_vps', 'antigravity', 'chatgpt'])
  })

  it('starts one channel further each image in round robin, skipping channels that are off', () => {
    const rr = { ...config, mode: 'round_robin' as const, enabled: { ...config.enabled, antigravity: false } }
    expect([0, 1, 2].map((turn) => channelOrder(rr, turn))).toEqual([
      ['gemini_vps', 'chatgpt'],
      ['chatgpt', 'gemini_vps'],
      ['gemini_vps', 'chatgpt'],
    ])
  })

  it('starts every slide of one post at the same channel, and spreads posts over all channels', () => {
    const rr = { ...config, mode: 'round_robin' as const }
    const post = '3f6c1e2a-9b7d-4c51-8e0a-2d4b6f8a1c33'
    expect(groupTurn(post)).toBe(groupTurn(post))
    const firsts = Array.from({ length: 300 }, (_, i) => channelOrder(rr, groupTurn(`post-${i}`))[0])
    for (const channel of ['gemini_vps', 'antigravity', 'chatgpt'] as const) {
      expect(firsts.filter((first) => first === channel).length).toBeGreaterThan(70)
    }
  })
})

describe('readCookieHeader', () => {
  it('reads the header value, with or without "Cookie:"', () => {
    expect(readCookieHeader('Cookie: NID=1; __Secure-1PSID=abc.def; __Secure-1PSIDTS=sid ')).toBe('NID=1; __Secure-1PSID=abc.def; __Secure-1PSIDTS=sid')
  })

  it('reads rows copied from Chrome’s cookie table', () => {
    expect(readCookieHeader('__Secure-1PSID\tabc\t.google.com\n__Secure-1PSIDTS\tsid\t.google.com')).toBe('__Secure-1PSID=abc; __Secure-1PSIDTS=sid')
  })

  it('refuses text without the sign-in cookie', () => {
    expect(readCookieHeader('NID=1; SID=2')).toBeNull()
    expect(readCookieHeader('halo')).toBeNull()
  })
})

describe('classifyGeminiVps', () => {
  it('explains a spent limit with Google’s reset time', () => {
    expect(classifyGeminiVps(503, 'Usage limit exceeded for model gemini-3-pro. Resets at 13:44 (in 3h 44m).', NOW)).toEqual({
      kind: 'limit_habis',
      until: '2026-12-25T13:44:00.000Z',
    })
    expect(classifyGeminiVps(429, 'Too many requests', NOW)).toEqual({ kind: 'limit_habis', until: null })
  })

  it('tells a rejected cookie from a missing one', () => {
    expect(classifyGeminiVps(500, 'Failed to initialize client. The server no longer accepts the cookies.', NOW).kind).toBe('cookie_ditolak')
    expect(classifyGeminiVps(401, 'Unauthorized', NOW).kind).toBe('cookie_ditolak')
    expect(classifyGeminiVps(503, 'Gemini menjawab teks: apakah kamu sudah masuk?', NOW).kind).toBe('cookie_kosong')
  })

  it('recognises a blocked address, an unreachable server and the rest', () => {
    expect(classifyGeminiVps(500, 'Your IP has been temporarily flagged or blocked', NOW).kind).toBe('ip_diblokir')
    expect(classifyGeminiVps(0, '', NOW).kind).toBe('mati')
    expect(classifyGeminiVps(502, 'Bad gateway', NOW).kind).toBe('mati')
    expect(classifyGeminiVps(200, 'Jawaban tanpa gambar', NOW).kind).toBe('tanpa_gambar')
    // Seen 2026-12-25: "Design in" holds "sign in", which left the channel out for 15 minutes as signed out.
    expect(classifyGeminiVps(200, 'Gemini menjawab tanpa gambar: **Design inner carousel slide** Establishing the visual flow', NOW).kind).toBe('tanpa_gambar')
    expect(classifyGeminiVps(400, 'Prompt ditolak', NOW).kind).toBe('lainnya')
  })
})

describe('skipUntil', () => {
  it('keeps Google’s reset time, else waits by kind, and never skips an unknown error', () => {
    expect(skipUntil({ kind: 'limit_habis', until: '2026-12-25T13:44:00.000Z' }, NOW)).toBe('2026-12-25T13:44:00.000Z')
    expect(skipUntil({ kind: 'limit_habis', until: null }, NOW)).toBe('2026-12-25T11:00:00.000Z')
    expect(skipUntil({ kind: 'cookie_ditolak', until: null }, NOW)).toBe('2026-12-25T10:15:00.000Z')
    expect(skipUntil({ kind: 'mati', until: null }, NOW)).toBe('2026-12-25T10:02:00.000Z')
    expect(skipUntil({ kind: 'lainnya', until: null }, NOW)).toBeNull()
  })
})

describe('cookieProgress', () => {
  const saved = { version: 4, updatedAt: '2026-12-25T10:00:00.000Z', appliedVersion: 3, appliedAt: '2026-12-25T09:00:00.000Z' }
  const applied = { ...saved, appliedVersion: 4, appliedAt: '2026-12-25T10:01:00.000Z' }
  const status = (state: 'sehat' | 'gagal', updatedAt: string, errorKind: 'cookie_ditolak' | 'mati' | 'belum_dipasang' | null = null) => ({ state, errorKind, updatedAt })
  const at = (time: string) => Date.parse(`2026-12-25T${time}.000Z`)

  it('follows the saved cookie from the worker to the sign-in check', () => {
    expect(cookieProgress(4, saved, status('sehat', '2026-12-25T09:30:00.000Z'), at('10:00:30'))).toEqual({ step: 'menunggu' })
    expect(cookieProgress(4, saved, status('gagal', '2026-12-25T10:00:40.000Z', 'belum_dipasang'), at('10:00:40'))).toEqual({ step: 'gagal', kind: 'belum_dipasang' })
    // The status from before the cookie was applied says nothing about it.
    expect(cookieProgress(4, applied, status('sehat', '2026-12-25T09:30:00.000Z'), at('10:01:10'))).toEqual({ step: 'mengecek' })
    expect(cookieProgress(4, applied, status('sehat', '2026-12-25T10:01:20.000Z'), at('10:01:20'))).toEqual({ step: 'masuk' })
    expect(cookieProgress(4, applied, status('gagal', '2026-12-25T10:01:30.000Z', 'cookie_ditolak'), at('10:01:30'))).toEqual({ step: 'gagal', kind: 'cookie_ditolak' })
    // An image that failed while Gemini-FastAPI restarted doesn't end the wait, until the failure stands.
    expect(cookieProgress(4, applied, status('gagal', '2026-12-25T10:01:05.000Z', 'mati'), at('10:01:30'))).toEqual({ step: 'mengecek' })
    expect(cookieProgress(4, applied, status('gagal', '2026-12-25T10:03:00.000Z', 'mati'), at('10:03:30'))).toEqual({ step: 'gagal', kind: 'mati' })
  })
})

describe('quotaMayReplace', () => {
  const read = '2026-12-26T05:00:00.000Z'
  const status = (state: 'sehat' | 'gagal', errorKind: ChannelErrorKind | null, updatedAt: string) => ({ state, errorKind, updatedAt })

  it('replaces a spent limit, an unreachable 9Router or a success written before the reading', () => {
    expect(quotaMayReplace(null, read)).toBe(true)
    expect(quotaMayReplace(status('gagal', 'limit_habis', '2026-12-25T08:24:55.347Z'), read)).toBe(true)
    expect(quotaMayReplace(status('gagal', 'mati', '2026-12-26T04:59:00.000Z'), read)).toBe(true)
    expect(quotaMayReplace(status('sehat', null, '2026-12-26T04:59:59.000Z'), read)).toBe(true)
  })

  it('never replaces a status written after the reading', () => {
    expect(quotaMayReplace(status('gagal', 'limit_habis', '2026-12-26T05:00:30.000Z'), read)).toBe(false)
  })

  it('keeps another failure for 15 minutes', () => {
    expect(quotaMayReplace(status('gagal', 'lainnya', '2026-12-26T04:50:00.000Z'), read)).toBe(false)
    expect(quotaMayReplace(status('gagal', 'lainnya', '2026-12-26T04:45:00.000Z'), read)).toBe(true)
  })
})
