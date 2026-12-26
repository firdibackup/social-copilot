import { describe, expect, it } from 'vitest'
import { creditReportMessage, dueReportSlot } from './credit-report-options'
import { readChannelConfig } from './image-channel-options'
import type { ChannelOverview } from './image-channel-status'

const wib = (time: string) => Date.parse(`${time}+07:00`)

describe('dueReportSlot', () => {
  it('sends each WIB slot once, within 10 minutes of its hour', () => {
    expect(dueReportSlot(wib('2026-12-26T11:00:30'), null)).toEqual({ key: '2026-12-26T11', number: 2 })
    expect(dueReportSlot(wib('2026-12-26T11:05:00'), '2026-12-26T11')).toBeNull()
    expect(dueReportSlot(wib('2026-12-26T11:11:00'), null)).toBeNull()
    expect(dueReportSlot(wib('2026-12-26T23:02:00'), '2026-12-26T19')).toEqual({ key: '2026-12-26T23', number: 5 })
    expect(dueReportSlot(wib('2026-12-27T03:00:00'), null)).toBeNull()
    expect(dueReportSlot(wib('2026-12-27T07:00:00'), '2026-12-26T23')).toEqual({ key: '2026-12-27T07', number: 1 })
  })
})

describe('creditReportMessage', () => {
  const usage = { last5h: 3, last24h: 40, last7d: 90, failed24h: 2 }
  const overview = (status: ChannelOverview['status']): ChannelOverview => ({ status, usage })
  const healthy = { state: 'sehat' as const, errorKind: null, errorDetail: null, until: null, updatedAt: '2026-12-26T03:59:00Z' }

  it('lists every channel in the admin order with credits, images left and what needs a look', () => {
    const text = creditReportMessage({
      now: new Date(wib('2026-12-26T11:00:00')),
      label: 'laporan 2 dari 5',
      config: readChannelConfig(null),
      overview: {
        gemini_vps: overview(healthy),
        antigravity: overview(healthy),
        chatgpt: overview({ state: 'gagal', errorKind: 'limit_habis', errorDetail: null, until: '2026-12-26T08:30:00Z', updatedAt: '2026-12-26T03:59:00Z' }),
      },
      gemini: {
        checkedAt: '2026-12-26T03:58:00Z', plan: 'PLUS', perImage: 30, measured: true, pendingUsed: 0, pendingImages: 0,
        windows: [{ key: '5h', remaining: 1032, total: 1200, resetAt: '2026-12-26T07:22:00Z' }],
      },
      quota: {
        checkedAt: '2026-12-26T03:59:00Z',
        accounts: [
          {
            id: 'a', provider: 'antigravity', number: 1, plan: null, available: true, images: 0,
            windows: [{ key: 'gemini-3.1-flash-image', remaining: 75, resetAt: null }],
            rates: { 'gemini-3.1-flash-image': { perImage: 12.5, seeded: true, lastUsed: 25, lastImages: 0, pendingUsed: 0, pendingImages: 0 } },
          },
          {
            id: 'c1', provider: 'codex', number: 1, plan: 'plus', available: true, images: 0,
            windows: [{ key: 'session', remaining: 0, resetAt: '2026-12-26T08:30:00Z' }, { key: 'weekly', remaining: 70, resetAt: null }],
            rates: {},
          },
          { id: 'c2', provider: 'codex', number: 2, plan: null, available: false, images: 0, windows: [], rates: {} },
        ],
      },
    })
    expect(text.replace(/\u00a0/g, ' ')).toBe([
      '📊 LAPORAN KREDIT SALURAN GAMBAR',
      '26 Des, 11.00 WIB · laporan 2 dari 5',
      '',
      'Sisa semua saluran: ± 40 gambar',
      'Mode: Prioritas',
      '',
      '1. Google Gemini VPS 🟢 Sehat',
      '   Kredit 5 jam: 1.032 dari 1.200 (pulih 14.22)',
      '   Cukup ± 34 gambar (± 30 kredit/gambar)',
      '   Dibuat: 3 (5 jam) · 40 (24 jam) · gagal 2 (24 jam)',
      '',
      '2. Antigravity 9Router 🟢 Sehat',
      '   Akun 1: mingguan 75% · ± 6 gambar',
      '   Total ± 6 gambar dari 1 akun',
      '   Dibuat: 3 (5 jam) · 40 (24 jam) · gagal 2 (24 jam)',
      '',
      '3. ChatGPT 9Router 🔴 Limit habis, sampai 15.30',
      '   Akun 1: 5 jam 0% · mingguan 70% · ± 0 gambar (pulih 15.30)',
      '   Akun 2: tidak terbaca',
      '   Total ± 0 gambar dari 1 akun',
      '   Dibuat: 3 (5 jam) · 40 (24 jam) · gagal 2 (24 jam)',
      '',
      '⚠️ Perlu dicek',
      '- Akun tidak terbaca: ChatGPT 2',
      '',
      'Jadwal: 07.00, 11.00, 15.00, 19.00, 23.00 WIB',
    ].join('\n'))
  })
})
