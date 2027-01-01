import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dbMock } from '@/test/query-mock'
import { db } from './supabase'
import { postContentProblem, projectContentProblem } from './tiktok-content'
import { emptyDoc, newClip } from './video/defaults'
import { loadVideoAssets } from './video/media'

vi.mock('./supabase', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./supabase')>()),
  db: vi.fn(),
}))
vi.mock('./video/media', () => ({ loadVideoAssets: vi.fn() }))

const FILE = '0f72cb58-dd04-4e85-bb7a-850895de20cd'
const ok = (data: unknown) => ({ data, error: null })

function answer(...data: unknown[]) {
  const mock = dbMock(data.map(ok))
  vi.mocked(db).mockReturnValue(mock.client as never)
  return mock.chains
}

const film = (sourceUrl: string) => ({ doc: { ...emptyDoc(), clips: [{ ...newClip({ kind: 'video', assetId: FILE, trimStartMs: 0, speed: 1, volume: 1 }), sourceUrl }] } })
const files = (...sources: (string | null)[]) =>
  vi.mocked(loadVideoAssets).mockResolvedValue({ files: sources.map((source_url) => ({ source_url })) } as never)

beforeEach(() => files(null))

describe('postContentProblem', () => {
  it('finds a stamped logo, also under a slide whose layers were edited', async () => {
    const chains = answer(null, [{ asset_id: 'edited' }], [{ original_asset_id: 'drawn' }, { original_asset_id: null }], [{ include_logo: true }])
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBe('logo')
    expect(chains[3]).toContainEqual(['in', 'asset_id', ['edited', 'drawn']])
  })

  const text = (...texts: string[]) => ({
    original_asset_id: null,
    doc: {
      v: 1, width: 1080, height: 1350,
      layers: texts.map((words, index) => ({
        id: `t${index}`, kind: 'text', x: 0, y: 0, w: 400, h: 80, text: words, font: 'Inter', size: 40, weight: 700,
        color: '#000000', align: 'left', lineHeight: 1.2,
      })),
    },
  })
  const owner = [[{ name: 'Kopi Senja', website_url: 'https://www.kopisenja.id/menu' }], [{ username: 'kopisenja.id' }]]
  const slides = (...texts: string[]) => answer(null, [{ asset_id: 'a' }], [text(...texts)], [], ...owner)

  it.each(['KOPI\nSENJA', '@kopisenja.id', 'Ikuti @kopisenja.id.', 'kopisenja.id'])('finds %j, which a template puts on a slide', async (words) => {
    slides('5 cara seduh kopi', words)
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBe('brand')
  })

  it('takes words that only sound like the owner', async () => {
    slides('Cerita Kopi Senja hari ini', 'Resep dari @kopisenja.idn', 'Geser')
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBeNull()
  })

  it('reads the words of a slide that AI drew', async () => {
    answer(null, [{ asset_id: 'a' }], [], [{ asset_id: 'a', include_logo: false, headline: '# Coba besok\nIkuti @kopisenja.id' }], ...owner)
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBe('brand')
    answer(null, [{ asset_id: 'b' }], [{ ...text('Coba besok'), original_asset_id: 'a' }], [{ asset_id: 'a', include_logo: false, headline: 'Ikuti @kopisenja.id' }], ...owner)
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBeNull()
  })

  it('takes slides without a logo and posts without a photo', async () => {
    answer(null, [{ asset_id: 'a' }], [], [{ include_logo: false, headline: null }])
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBeNull()
    answer(null, [])
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBeNull()
  })

  it('looks at the film of a Reels post, unless its project is gone', async () => {
    answer({ project_id: 'project-1' }, film('https://www.tiktok.com/@someone/video/1'))
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBe('not_original')
    answer({ project_id: null })
    await expect(postContentProblem('user-1', 'post-1')).resolves.toBeNull()
  })
})

describe('projectContentProblem', () => {
  it('refuses film of another platform, named by the clip or by its file', async () => {
    answer(film('https://www.instagram.com/reel/abc/'))
    await expect(projectContentProblem('user-1', 'project-1')).resolves.toBe('not_original')
    files('https://vt.tiktok.com/abc')
    answer(film(''))
    await expect(projectContentProblem('user-1', 'project-1')).resolves.toBe('not_original')
  })

  it("takes the owner's own film and free pictures", async () => {
    files(null, 'https://commons.wikimedia.org/wiki/File:Kopi.jpg', 'not an address')
    answer(film(''))
    await expect(projectContentProblem('user-1', 'project-1')).resolves.toBeNull()
  })
})
