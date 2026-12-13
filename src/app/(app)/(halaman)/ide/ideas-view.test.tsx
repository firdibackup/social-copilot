import { NextIntlClientProvider } from 'next-intl'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import ideas from '../../../../../messages/id/ideas.json'
import { upcomingMoments } from '@/lib/sales-moments'
import type { TrendIdea } from '@/lib/trend-options'
import { IdeasView } from './ideas-view'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('./actions', () => ({ startTrendCarouselAction: vi.fn(), startMomentCarouselAction: vi.fn() }))

const now = Date.parse('2026-12-13T20:00:00Z')
const idea: TrendIdea = {
  id: '11111111-1111-4111-8111-111111111111', url: 'https://www.cnnindonesia.com/teknologi/1/a',
  title: 'Bill Gates Peringatkan Tiap Pekan Ada Serangan Siber pada 2027', summary: 'Serangan siber diperkirakan tiap pekan mulai 2027.',
  angle: 'Akun toko online rawan diretas. Slide: checklist keamanan.', category: 'teknologi', score: 66,
  source: 'CNN Indonesia', publishedAt: '2026-12-13T17:30:00Z', made: true,
}

const render = (props: Partial<Parameters<typeof IdeasView>[0]> = {}) => renderToStaticMarkup(
  <NextIntlClientProvider locale="id" messages={{ ideas }} timeZone="Asia/Jakarta">
    <IdeasView ideas={[idea]} lockedCount={0} lastRunAt="2026-12-13T19:55:00Z" moments={upcomingMoments(new Date(now))} now={now} locale="id" failed={false} {...props} />
  </NextIntlClientProvider>,
)

describe('IdeasView', () => {
  it('shows an idea with its angle, score, source link and made state', () => {
    const html = render()
    expect(html).toContain('Bill Gates Peringatkan')
    expect(html).toContain('Akun toko online rawan diretas.')
    expect(html).toContain('Skor 66 dari 100')
    expect(html).toContain('rel="noopener noreferrer nofollow"')
    expect(html).toContain('Sudah dibuat')
    expect(html).toContain('Diperbarui 5 mnt lalu')
  })

  it('lists the nearest sales moments with how far away they are', () => {
    const html = render()
    expect(html).toContain('Hari Ibu')
    expect(html).toContain('8 hari lagi · 22 Des')
    expect(html).toContain('Gajian Des')
  })

  it('counts the ideas kept for paid plans and links to the plans', () => {
    const html = render({ lockedCount: 289 })
    expect(html).toContain('289 ide lainnya khusus paket berbayar')
    expect(html).toContain('href="/langganan"')
  })

  it('explains an empty list instead of showing nothing', () => {
    expect(render({ ideas: [], lastRunAt: null })).toContain('Ide tren pertama sedang disiapkan')
  })
})
