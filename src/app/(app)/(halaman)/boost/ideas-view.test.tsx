import { createTranslator, NextIntlClientProvider } from 'next-intl'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ideasEn from '../../../../../messages/en/ideas.json'
import ideas from '../../../../../messages/id/ideas.json'
import { isMomentAngle, MOMENT_ANGLES, upcomingMoments } from '@/lib/sales-moments'
import type { TrendIdea } from '@/lib/trend-options'
import { IdeasView } from './ideas-view'
import { momentText } from './moment-text'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('./tiktok-actions', () => ({ startTikTokReelAction: vi.fn(), startTikTokCarouselAction: vi.fn(), hideTikTokAction: vi.fn() }))
vi.mock('./actions', () => ({ startTrendCarouselAction: vi.fn(), startMomentCarouselAction: vi.fn(), startTrendReelAction: vi.fn() }))

const now = Date.parse('2026-12-13T20:00:00Z')
const idea: TrendIdea = {
  id: '11111111-1111-4111-8111-111111111111', url: 'https://www.cnnindonesia.com/teknologi/1/a',
  title: 'Bill Gates Peringatkan Tiap Pekan Ada Serangan Siber pada 2027', summary: 'Serangan siber diperkirakan tiap pekan mulai 2027.',
  angle: 'Akun toko online rawan diretas. Slide: checklist keamanan.', category: 'teknologi', score: 66,
  source: 'CNN Indonesia', publishedAt: '2026-12-13T17:30:00Z', made: true, work: null,
  imageUrl: 'https://akcdn.detik.net.id/visual/2020/07/01/bill-gates-2_169.jpeg?w=360&q=90',
}

const render = (props: Partial<Parameters<typeof IdeasView>[0]> = {}) => renderToStaticMarkup(
  <NextIntlClientProvider locale="id" messages={{ ideas }} timeZone="Asia/Jakarta">
    <IdeasView ideas={[idea]} lockedCount={0} lastRunAt="2026-12-13T19:55:00Z" moments={upcomingMoments(new Date(now))} now={now} locale="id" failed={false} {...props} />
  </NextIntlClientProvider>,
)

describe('Viral di TikTok', () => {
  const trend = {
    id: '22222222-2222-4222-8222-222222222222', url: 'https://www.tiktok.com/@rina/video/7300000000000000001', maker: 'rina', caption: '', title: 'Cromboloni lagi ramai', summary: 'Antre panjang.',
    angle: 'Cerita adonan', category: 'kuliner' as const, likes: 13_900, comments: null, thumbUrl: null, postedAt: '2026-12-13T10:00:00Z', seenAt: '2026-12-13T20:00:00Z', pillarId: 'p1', matched: true, made: false,
  }
  const tiktok = { trends: [trend], lastRunAt: null, pillars: [{ id: 'p1', name: 'Di balik dapur' }], failed: false }

  it('has no tab for whoever may not use it', () => {
    expect(render()).not.toContain('Viral di TikTok')
    expect(render({ tiktok })).toContain('Viral di TikTok')
  })

  it('shows how fast a film is liked, who made it and the pillar it fits', () => {
    const html = render({ tiktok, reels: true, initialTab: 'tiktok' })
    for (const text of ['13,9', '1,4', '@rina', 'Di balik dapur', 'Cerita adonan', 'Jadikan Reels', 'Buat carousel']) expect(html).toContain(text)
    expect(render({ tiktok, initialTab: 'tiktok', reelsMade: { [trend.id]: 'v1' } })).toContain('href="/video/v1"')
  })
})

describe('IdeasView', () => {
  it('shows an idea with its angle, score, source link and made state', () => {
    const html = render()
    expect(html).toContain('Bill Gates Peringatkan')
    expect(html).toContain('Akun toko online rawan diretas.')
    expect(html).toContain('Cocok untuk usaha: 66/100')
    expect(html).toContain('rel="noopener noreferrer nofollow"')
    expect(html).toContain('Sudah dibuat')
    expect(html).toContain('Diperbarui 5 mnt lalu')
  })

  it('offers a Reel only to who may use the video editor, also for a story that has its carousel', () => {
    expect(render()).not.toContain('Jadikan Reels')
    expect(render({ reels: true })).toContain('Jadikan Reels')
    expect(render({ reels: true, ideas: [{ ...idea, work: { href: '/buat?id=p1', done: true } }] })).toContain('Jadikan Reels')
  })

  it('opens the Reel a story already has, and starts none once the daily share is used up', () => {
    const made = render({ reels: true, reelsMade: { [idea.id]: 'v1' } })
    expect(made).toContain('href="/video/v1"')
    expect(made).toContain('Buka Reels')
    expect(made).not.toContain('Jadikan Reels')
    const spent = render({ reels: true, reelsSpent: true })
    expect(spent).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Jadikan Reels/)
    expect(spent).toContain(ideas.reel.spent)
  })

  it('goes on with a boosted story instead of starting a second one', () => {
    const done = render({ ideas: [{ ...idea, work: { href: '/buat?id=p1', done: true } }] })
    expect(done).toContain('href="/buat?id=p1"')
    expect(done).toContain('Buka carousel')
    expect(done.slice(done.indexOf('<article'))).not.toContain('Boost jadi carousel')
    const draft = render({ ideas: [{ ...idea, work: { href: '/buat?ide=i1', done: false } }] })
    expect(draft).toContain('Belum selesai')
    expect(draft).toContain('Lanjutkan')
    expect(draft).not.toContain('Sudah dibuat')
  })

  it('opens Buat from the headline, which covers the whole card', () => {
    const heading = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(render())![1]
    expect(heading).toMatch(/<button type="button"[^>]*after:inset-0/)
    expect(heading).toContain('Bill Gates Peringatkan')
  })

  it('lists the nearest sales moments with how far away they are', () => {
    const html = render({ initialTab: 'moments' })
    expect(html).toContain('Hari Ibu')
    expect(html).toContain('8 hari lagi · 22 Des')
    expect(html).toContain('Gajian Des')
  })

  it('offers every category, also when the open ideas cover only one', () => {
    const html = render({ lockedCount: 40 })
    const group = html.slice(html.indexOf('role="group"'), html.indexOf('</div>', html.indexOf('role="group"')))
    expect(group.match(/<button/g)).toHaveLength(10)
    expect(group).toContain('Kuliner')
  })

  it('counts the ideas kept for Lite and links to the plans', () => {
    const html = render({ lockedCount: 289 })
    expect(html).toContain('289 ide lainnya terbuka dengan langganan Lite')
    expect(html).toContain('href="/langganan"')
  })

  it("shows the outlet's thumbnail without sending a referrer, and an icon when the story has none", () => {
    expect(render()).toContain('src="https://akcdn.detik.net.id/visual/2020/07/01/bill-gates-2_169.jpeg?w=360&amp;q=90"')
    expect(render()).toContain('referrerPolicy="no-referrer"')
    expect(render({ ideas: [{ ...idea, imageUrl: null }] })).not.toContain('<img')
  })

  it('explains an empty list instead of showing nothing', () => {
    expect(render({ ideas: [], lastRunAt: null })).toContain('Ide tren pertama sedang disiapkan')
  })

  it('offers the three angles of a moment only after it is picked', () => {
    const html = render({ initialTab: 'moments' })
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('Ide hadiah Hari Ibu dari produk kami')
  })
})

describe('Boost FYP tabs', () => {
  it('shows trends first, and the saved ideas with the ones made by Boost marked', () => {
    expect(render()).toContain('aria-selected="true" aria-controls="boost-panel" class="-mb-px min-h-11 shrink-0 border-b-2 px-3 text-sm font-semibold transition-colors border-accent text-ink">Tren Hari Ini')
    const html = render({ initialTab: 'saved', saved: [{ id: '22222222-2222-4222-8222-222222222222', title: 'Tarif KRL naik', scripted: true, boosted: true }] })
    expect(html).toContain('href="/buat?ide=22222222-2222-4222-8222-222222222222"')
    expect(html).toContain('Tarif KRL naik')
    expect(render({ initialTab: 'saved' })).toContain(ideas.empty.saved)
  })
})

describe('moment angles', () => {
  // Every moment a year ahead, in both languages, has three angles to pick from.
  const moments = upcomingMoments(new Date(now), 400, 100)
  it.each([['id', ideas], ['en', ideasEn]] as const)('are written for every moment in %s', (locale, messages) => {
    const t = createTranslator({ locale, messages: { ideas: messages }, namespace: 'ideas' })
    for (const moment of moments) {
      const { angles } = momentText(t, moment, locale)
      expect(MOMENT_ANGLES.map((angle) => angles[angle]).filter((text) => text && !text.startsWith('ideas.'))).toHaveLength(3)
    }
  })

  it('only takes a1 to a3 from the browser', () => {
    expect(MOMENT_ANGLES.every(isMomentAngle)).toBe(true)
    expect([undefined, 'a4', 'prompt', 1].some(isMomentAngle)).toBe(false)
  })
})
