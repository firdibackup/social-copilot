import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { expect, it, vi } from 'vitest'

const order = vi.hoisted(() => [] as string[])
vi.mock('../supabase', () => ({ db: () => ({}) }))
vi.mock('../template-render', async original => ({
  ...(await original<typeof import('../template-render')>()),
  loadFonts: async () => { order.push('loaded') },
  family: (name: string) => { order.push(name); return name },
}))
import { renderCover } from './cover-auto'

// The canvas keeps the stand-in of a family that was measured before it was there (staging, 30 Dec 2026: every title in DejaVu Serif).
it('asks for no letters before they are loaded', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'sampul-')), 'foto.png')
  await writeFile(file, await sharp({ create: { width: 90, height: 160, channels: 3, background: '#445566' } }).png().toBuffer())
  await renderCover({ slug: 'kabar-terkini', words: { label: '', title: 'Rumah 6x12 meter', number: '', support: '' }, owner: { handle: 'kopisenja.id', brand: '' }, tint: null }, { x: 0.5, y: 0.5 }, file)
  expect(order[0]).toBe('loaded')
  expect(order).toContain('Plus Jakarta Sans')
})
