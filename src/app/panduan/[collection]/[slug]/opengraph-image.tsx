import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'
import { findGuideArticle, guideArticles, guideCollections } from '@/lib/guide'

/**
 * Each article's link picture (Design's template, Shared/carousely/seo-og/spec.md): the Carousely card with the
 * collection and the title, between two peeking slides. Indonesian, the language search engines index; built once.
 */
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const alt = 'Panduan Carousely'

export function generateStaticParams() {
  return guideArticles('id').map((article) => ({ collection: article.collection, slug: article.slug }))
}

const C = { bg: '#F7F5FF', card: '#FFFFFF', ink: '#171827', muted: '#6B6D80', hairline: '#E7E7F0', primary: '#6558F5', pillBg: '#EEEBFE', pillText: '#4F43D9', dot: '#D9D4FB' }

/** ≤32 characters 60 px, ≤44 54 px, longer 48 px: three lines at most in the 504 px column. */
export const titleSize = (title: string) => (title.length <= 32 ? 60 : title.length <= 44 ? 54 : 48)

const asset = (name: string) => readFile(join(process.cwd(), 'assets/og', name))

export default async function Image({ params }: { params: Promise<{ collection: string; slug: string }> }) {
  const { collection, slug } = await params
  const article = findGuideArticle('id', collection, slug)
  const group = guideCollections('id').find((item) => item.id === collection)
  const title = article?.title ?? 'Panduan Carousely'
  const label = group ? `Panduan · ${group.title}` : 'Panduan'
  const [bold, semi, medium, semiInter, mark] = await Promise.all([
    asset('BricolageGrotesque-Bold-opsz48.ttf'), asset('BricolageGrotesque-SemiBold-opsz24.ttf'),
    asset('Inter-Medium.ttf'), asset('Inter-SemiBold.ttf'), asset('carousely-mark-128.png'),
  ])
  const fs = titleSize(title)
  const bar = (width: number, opacity: number) => <div style={{ display: 'flex', width, height: 12, borderRadius: 6, background: `rgba(255,255,255,${opacity})`, marginTop: 12 }} />
  const peek = (left: boolean) => (
    <div style={{
      position: 'absolute', top: 147, left: left ? 72 : 948, width: 180, height: 336, borderRadius: 28, display: 'flex', flexDirection: 'column',
      padding: 28, justifyContent: 'flex-end',
      backgroundImage: left ? 'linear-gradient(160deg, #D9D3FF 0%, #A59BFA 100%)' : 'linear-gradient(160deg, #8478F7 0%, #63CFE6 100%)',
    }}>{bar(96, 0.95)}{bar(124, 0.7)}{bar(72, 0.7)}</div>
  )
  const dot = (width: number, color: string) => <div style={{ display: 'flex', width, height: 10, borderRadius: 5, background: color }} />

  return new ImageResponse(
    (
      <div style={{
        width: 1200, height: 630, display: 'flex', position: 'relative', background: C.bg, fontFamily: 'Inter',
        backgroundImage: 'radial-gradient(circle at 18% 12%, #ECE8FF 0%, rgba(247,245,255,0) 45%), radial-gradient(circle at 85% 90%, #E3F6FB 0%, rgba(247,245,255,0) 40%)',
      }}>
        {peek(true)}
        {peek(false)}
        <div style={{
          position: 'absolute', top: 56, left: 300, width: 600, height: 518, display: 'flex', flexDirection: 'column',
          background: C.card, borderRadius: 32, border: `1px solid ${C.hairline}`, padding: '44px 48px', boxShadow: '0 30px 60px -30px rgba(101,88,245,0.45)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <img src={`data:image/png;base64,${mark.toString('base64')}`} width={48} height={48} alt="" />
            <div style={{ display: 'flex', fontFamily: 'Bricolage', fontWeight: 600, fontSize: 28, color: C.ink, letterSpacing: -0.3 }}>Carousely</div>
          </div>
          <div style={{ display: 'flex', marginTop: 36 }}>
            <div style={{ display: 'flex', background: C.pillBg, color: C.pillText, fontWeight: 600, fontSize: 22, lineHeight: 1, padding: '9px 16px', borderRadius: 999, maxWidth: 504 }}>
              {label.length > 40 ? `${label.slice(0, 39)}…` : label}
            </div>
          </div>
          <div style={{ display: 'flex', marginTop: 24, width: 504, fontFamily: 'Bricolage', fontWeight: 700, fontSize: fs, lineHeight: 1.08, letterSpacing: -0.02 * fs, color: C.ink, lineClamp: 3 }}>{title}</div>
          <div style={{ position: 'absolute', left: 48, bottom: 40, display: 'flex', alignItems: 'center', gap: 10, fontWeight: 500, fontSize: 22, color: C.muted }}>
            <div style={{ display: 'flex', width: 8, height: 8, borderRadius: 4, background: C.primary }} />
            carousely.ai.id
          </div>
        </div>
        <div style={{ position: 'absolute', top: 598, left: 0, width: 1200, display: 'flex', justifyContent: 'center', gap: 10 }}>
          {dot(10, C.dot)}{dot(28, C.primary)}{dot(10, C.dot)}
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Bricolage', data: bold, weight: 700, style: 'normal' },
        { name: 'Bricolage', data: semi, weight: 600, style: 'normal' },
        { name: 'Inter', data: medium, weight: 500, style: 'normal' },
        { name: 'Inter', data: semiInter, weight: 600, style: 'normal' },
      ],
    },
  )
}
