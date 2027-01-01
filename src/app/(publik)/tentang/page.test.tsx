import { expect, it, vi } from 'vitest'
import { createTranslator } from 'next-intl'
import { prerender } from 'react-dom/static'
import enLanding from '../../../../messages/en/landing.json'
import idLanding from '../../../../messages/id/landing.json'
import { COMPANY } from '@/lib/company'
import { BLOG_COPY } from '../blog/blog-ui'
import AboutPage, { generateMetadata } from './page'

const state = vi.hoisted(() => ({ locale: 'id' as 'id' | 'en' }))
vi.mock('next-intl/server', () => ({
  getLocale: async () => state.locale,
  getTranslations: async (namespace: string) => createTranslator({ locale: state.locale, messages: { landing: state.locale === 'en' ? enLanding : idLanding }, namespace: namespace as 'landing' }),
}))

it.each([['id', idLanding], ['en', enLanding]] as const)('about page (%s): one h1, exact title, own canonical, AboutPage data and the published contacts', async (locale, landing) => {
  state.locale = locale
  const copy = landing.pages.tentang
  const { prelude } = await prerender(<AboutPage />)
  const html = await new Response(prelude).text()
  expect(html.match(/<h1\b[^>]*>[^<]*<\/h1>/g)).toEqual([`<h1>${copy.heading}</h1>`])
  expect(html).toContain(copy.namesText)
  for (const href of [BLOG_COPY.authorUrl, `mailto:${COMPANY.email}`, COMPANY.phoneHref]) expect(html).toContain(`href="${href}"`)
  expect(await generateMetadata()).toMatchObject({ title: { absolute: copy.title }, description: copy.description, alternates: { canonical: '/tentang' } })
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1])['@graph'] as { '@type': string }[]
  expect(graph.map((node) => node['@type'])).toEqual(['BreadcrumbList', 'Organization', 'AboutPage'])
})
