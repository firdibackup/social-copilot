import { NextIntlClientProvider } from 'next-intl'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { Asset } from '@/lib/assets'
import editor from '../../../../messages/id/editor.json'
import { PhotoPicker } from './photo-picker'

vi.mock('@/components/upload-button', () => ({ UploadButton: () => null }))
vi.mock('./thumbnail', () => ({ Thumbnail: ({ id }: { id: string }) => <i data-photo={id} /> }))

const photo = (id: string, origin: Asset['origin']) => ({ id, origin, url: '' }) as Asset
const render = (library: Asset[]) => renderToStaticMarkup(
  <NextIntlClientProvider locale="id" messages={{ editor }} timeZone="Asia/Jakarta">
    <PhotoPicker dialogRef={{ current: null }} library={library} loading={false} error={null} onRetry={() => {}} selected={[]} max={10}
      onToggle={() => {}} onUploaded={() => {}} onDone={() => {}} />
  </NextIntlClientProvider>,
)
const shown = (html: string) => [...html.matchAll(/data-photo="(\w+)"/g)].map((match) => match[1])

it('opens on the own photos and keeps AI results in their own list', () => {
  const html = render([photo('own', 'upload'), photo('slide', 'ai'), photo('site', 'website')])
  expect(shown(html)).toEqual(['own', 'site'])
  expect(html).toMatch(/aria-pressed="true"[^>]*>Foto saya <span[^>]*>2<.*aria-pressed="false"[^>]*>Hasil AI <span[^>]*>1</)
})

it('opens on AI results for an account without own photos, and has no switch for an empty library', () => {
  expect(shown(render([photo('slide', 'ai')]))).toEqual(['slide'])
  const empty = render([])
  expect(empty).toContain('Belum ada foto di Aset')
  expect(empty).not.toContain('Hasil AI')
})
